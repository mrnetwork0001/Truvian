/**
 * Loads the official sanctions lists, each from its publisher:
 *   OFAC_SDN      US Treasury OFAC Specially Designated Nationals (SDN.CSV, ALT.CSV)
 *   OFAC_NON_SDN  US Treasury OFAC consolidated non-SDN lists (CONS_PRIM.CSV, CONS_ALT.CSV)
 *   UN            UN Security Council Consolidated List (consolidated.xml)
 *   UK            UK Sanctions List, FCDO (UK-Sanctions-List.csv)
 * Each download is kept in SANCTIONS_CACHE_DIR, so a restart, or a publisher
 * that is down, falls back to the last copy fetched, and its age is reported.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eachCsvRow } from './csv.js';
import type { Entry, ListId, ListedName } from './match.js';

export interface ListMeta {
  list: ListId;
  title: string;
  publisher: string;
  source_url: string;
  published: string | null;
  fetched_at: string;
  entries: number;
}

export interface LoadedList { meta: ListMeta; entries: Entry[] }

const UA = 'truvian-sanctions/1.0 (+https://truth.truvian.xyz/sanctions/health)';
const OFAC = 'https://sanctionslistservice.ofac.treas.gov/api/PublicationPreview/exports';

interface Download { text: string; finalUrl: string; fetchedAt: string }

async function download(url: string): Promise<Download> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(180_000) });
      if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
      const text = await res.text();
      if (/^\s*<!doctype html/i.test(text)) throw new Error(`${url} returned an HTML page instead of the list`);
      return { text, finalUrl: res.url, fetchedAt: new Date().toISOString() };
    } catch (err) {
      last = err;
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

const nil = (v: string | undefined) => {
  const t = (v ?? '').trim();
  return t === '' || t === '-0-' ? '' : t;
};

/** OFAC legacy CSV (SDN.CSV / CONS_PRIM.CSV with ALT.CSV / CONS_ALT.CSV). */
export function parseOfac(list: ListId, prim: string, alt: string): Entry[] {
  const byId = new Map<string, Entry>();
  eachCsvRow(prim.replace(/\x1a/g, ''), (r) => {
    const id = nil(r[0]);
    const name = nil(r[1]);
    if (!id || !name) return;
    const kind = nil(r[2]).toLowerCase();
    const remarks = nil(r[11]);
    const names: ListedName[] = [{ text: name, weak: false }];
    // Weak a.k.a.s are published in the remarks, in single quotes: a.k.a. 'BNC'.
    for (const m of remarks.matchAll(/a\.k\.a\.,?\s*'([^']+)'/g)) names.push({ text: m[1]!, weak: true });
    const addresses = [...remarks.matchAll(/Digital Currency Address - [A-Za-z0-9]+ ([A-Za-z0-9]+)/g)].map((m) => m[1]!);
    byId.set(id, {
      list,
      id,
      name,
      type: kind === 'individual' ? 'individual' : kind === 'vessel' ? 'vessel' : kind === 'aircraft' ? 'aircraft' : 'entity',
      programs: nil(r[3]).split(/\]\s*\[/).map((p) => p.replace(/[[\]]/g, '').trim()).filter(Boolean),
      names,
      addresses,
    });
  });
  eachCsvRow(alt.replace(/\x1a/g, ''), (r) => {
    const e = byId.get(nil(r[0]));
    const text = nil(r[3]);
    if (e && text) e.names.push({ text, weak: false });
  });
  return [...byId.values()];
}

function xmlText(block: string, tag: string): string[] {
  const out: string[] = [];
  for (const m of block.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))) {
    const v = decodeXml(m[1]!).trim();
    if (v) out.push(v);
  }
  return out;
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** UN Security Council Consolidated List XML. */
export function parseUn(xml: string): Entry[] {
  const out: Entry[] = [];
  for (const [tag, type] of [['INDIVIDUAL', 'individual'], ['ENTITY', 'entity']] as const) {
    for (const m of xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))) {
      const b = m[1]!;
      const parts = ['FIRST_NAME', 'SECOND_NAME', 'THIRD_NAME', 'FOURTH_NAME'].flatMap((t) => xmlText(b, t).slice(0, 1));
      const name = parts.join(' ');
      if (!name) continue;
      const names: ListedName[] = [{ text: name, weak: false }];
      for (const a of b.matchAll(new RegExp(`<${tag}_ALIAS>([\\s\\S]*?)</${tag}_ALIAS>`, 'g'))) {
        const text = xmlText(a[1]!, 'ALIAS_NAME')[0];
        if (!text) continue;
        const quality = (xmlText(a[1]!, 'QUALITY')[0] ?? '').toLowerCase();
        names.push({ text, weak: quality === 'low' });
      }
      for (const t of xmlText(b, 'NAME_ORIGINAL_SCRIPT')) names.push({ text: t, weak: false });
      out.push({
        list: 'UN',
        id: xmlText(b, 'REFERENCE_NUMBER')[0] ?? xmlText(b, 'DATAID')[0] ?? name,
        name,
        type,
        programs: xmlText(b, 'UN_LIST_TYPE').slice(0, 1),
        names,
        addresses: [],
      });
    }
  }
  return out;
}

/** UK Sanctions List CSV (FCDO): one row per name and address; grouped by Unique ID. */
export function parseUk(text: string): { entries: Entry[]; reportDate: string | null } {
  let reportDate: string | null = null;
  let c: Record<'id' | 'n1' | 'n2' | 'n3' | 'n4' | 'n5' | 'n6' | 'kind' | 'strength' | 'script' | 'regime' | 'type', number> | null = null;
  const byId = new Map<string, Entry>();
  const seen = new Set<string>();
  eachCsvRow(text.replace(/^\uFEFF/, ''), (r) => {
    if (!c) {
      const rd = /^Report Date:\s*(.+)$/i.exec((r[0] ?? '').trim());
      if (rd) { reportDate = rd[1]!.trim(); return; }
      const ix = (k: string) => {
        const i = r.indexOf(k);
        if (i < 0) throw new Error(`UK list: column "${k}" not found`);
        return i;
      };
      c = {
        id: ix('Unique ID'), n6: ix('Name 6'), n1: ix('Name 1'), n2: ix('Name 2'), n3: ix('Name 3'), n4: ix('Name 4'), n5: ix('Name 5'),
        kind: ix('Name type'), strength: ix('Alias strength'), script: ix('Name non-latin script'), regime: ix('Regime Name'), type: ix('Designation Type'),
      };
      return;
    }
    const id = (r[c.id] ?? '').trim();
    if (!id) return;
    const given = [c.n1, c.n2, c.n3, c.n4, c.n5].map((i) => (r[i] ?? '').trim()).filter(Boolean);
    const text = [...given, (r[c.n6] ?? '').trim()].filter(Boolean).join(' ');
    const kind = (r[c.kind] ?? '').trim().toLowerCase();
    const weak = /low quality/i.test(r[c.strength] ?? '');
    const t = (r[c.type] ?? '').trim().toLowerCase();
    let e = byId.get(id);
    if (!e) {
      e = { list: 'UK', id, name: text, type: t === 'individual' ? 'individual' : t === 'ship' ? 'vessel' : 'entity', programs: [], names: [], addresses: [] };
      byId.set(id, e);
    }
    if (kind === 'primary name' && text) e.name = text;
    const regime = (r[c.regime] ?? '').trim();
    if (regime && !e.programs.includes(regime)) e.programs.push(regime);
    for (const [nm, w] of [[text, weak], [(r[c.script] ?? '').trim(), false]] as const) {
      const key = `${id}|${nm}|${w}`;
      if (!nm || seen.has(key)) continue;
      seen.add(key);
      e.names.push({ text: nm, weak: w });
    }
  });
  if (!c) throw new Error('UK list: header row not found');
  return { entries: [...byId.values()], reportDate };
}

const publishedFromOfac = (url: string) => /\/Published\/[^/]+\/(\d{4}-\d{2}-\d{2})\//.exec(url)?.[1] ?? null;

interface Source {
  list: ListId;
  title: string;
  publisher: string;
  urls: string[];
  build: (d: Download[]) => { entries: Entry[]; published: string | null };
}

export const SOURCES: Source[] = [
  {
    list: 'OFAC_SDN', title: 'OFAC Specially Designated Nationals (SDN) List', publisher: 'US Treasury, Office of Foreign Assets Control',
    urls: [`${OFAC}/SDN.CSV`, `${OFAC}/ALT.CSV`],
    build: ([p, a]) => ({ entries: parseOfac('OFAC_SDN', p!.text, a!.text), published: publishedFromOfac(p!.finalUrl) }),
  },
  {
    list: 'OFAC_NON_SDN', title: 'OFAC Consolidated (non-SDN) Sanctions List', publisher: 'US Treasury, Office of Foreign Assets Control',
    urls: [`${OFAC}/CONS_PRIM.CSV`, `${OFAC}/CONS_ALT.CSV`],
    build: ([p, a]) => ({ entries: parseOfac('OFAC_NON_SDN', p!.text, a!.text), published: publishedFromOfac(p!.finalUrl) }),
  },
  {
    list: 'UN', title: 'UN Security Council Consolidated List', publisher: 'United Nations Security Council',
    urls: ['https://scsanctions.un.org/resources/xml/en/consolidated.xml'],
    build: ([x]) => ({ entries: parseUn(x!.text), published: /dateGenerated="([0-9-]{10})/.exec(x!.text)?.[1] ?? null }),
  },
  {
    list: 'UK', title: 'UK Sanctions List', publisher: 'UK Foreign, Commonwealth & Development Office',
    urls: ['https://sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv'],
    build: ([c]) => {
      const { entries, reportDate } = parseUk(c!.text);
      return { entries, published: reportDate };
    },
  },
];

const cacheDir = () => process.env.SANCTIONS_CACHE_DIR ?? join(process.cwd(), '.cache', 'sanctions');

/**
 * Loads one list: downloads it fresh unless `cachedOnly`, saving the copy;
 * if the publisher fails, falls back to the saved copy. Throws when neither
 * is available.
 */
export async function loadList(src: Source, cachedOnly = false): Promise<LoadedList> {
  const dir = cacheDir();
  const file = (i: number) => join(dir, `${src.list}.${i}.raw`);
  const metaFile = join(dir, `${src.list}.meta.json`);
  let downloads: Download[] | null = null;
  if (!cachedOnly) {
    try {
      downloads = await Promise.all(src.urls.map(download));
      const built = src.build(downloads);
      if (built.entries.length < 100) throw new Error(`${src.list}: only ${built.entries.length} entries parsed; keeping the saved copy`);
      await mkdir(dir, { recursive: true });
      await Promise.all(downloads.map((d, i) => writeFile(file(i), d.text)));
      await writeFile(metaFile, JSON.stringify(downloads.map((d) => ({ finalUrl: d.finalUrl, fetchedAt: d.fetchedAt }))));
      return { meta: meta(src, built, downloads[0]!.fetchedAt), entries: built.entries };
    } catch (err) {
      if (cachedOnly) throw err;
      console.error(`[sanctions] ${src.list} download failed, using the saved copy: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const saved = JSON.parse(await readFile(metaFile, 'utf8')) as { finalUrl: string; fetchedAt: string }[];
  const texts = await Promise.all(src.urls.map((_, i) => readFile(file(i), 'utf8')));
  downloads = texts.map((text, i) => ({ text, finalUrl: saved[i]?.finalUrl ?? src.urls[i]!, fetchedAt: saved[i]?.fetchedAt ?? '' }));
  const built = src.build(downloads);
  return { meta: meta(src, built, downloads[0]!.fetchedAt), entries: built.entries };
}

function meta(src: Source, built: { entries: Entry[]; published: string | null }, fetchedAt: string): ListMeta {
  return { list: src.list, title: src.title, publisher: src.publisher, source_url: src.urls[0]!, published: built.published, fetched_at: fetchedAt, entries: built.entries.length };
}
