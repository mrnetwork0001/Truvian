/**
 * Truvian Sanctions miner: screens a person, entity or crypto address against
 * the official sanctions lists, read from each publisher (see lists.ts).
 *
 *   GET|POST /screen?name=...   SANCTIONS_SCREENING_MATCH_GENERAL
 *   GET      /health            lists loaded, entry counts, publication dates
 *
 * Every response leads with `answer`; `matched` is the scored field. The
 * lists are refreshed every 6 hours; a publisher that is down keeps its last
 * saved copy, and the answer names the lists and dates actually checked.
 * Matching rules: see match.ts and src/sanctions/README.md.
 *
 *   npx tsx src/sanctions/miner.ts   (port SANCTIONS_MINER_PORT, default 8796)
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { SOURCES, loadList, type ListMeta } from './lists.js';
import { SanctionsIndex, looksLikeAddress, type Entry, type Hit, type ListId } from './match.js';

const MAX_NAME_BYTES = 256;
const REFRESH_MS = 6 * 3600_000;
const SHORT: Record<ListId, string> = { OFAC_SDN: 'OFAC SDN', OFAC_NON_SDN: 'OFAC non-SDN', UN: 'UN Security Council', UK: 'UK Sanctions List' };

interface State { index: SanctionsIndex; lists: ListMeta[]; version: number; loadedAt: string }
let state: State | null = null;
const failures = new Map<ListId, string>();

export async function loadAll(cachedOnly = false): Promise<State> {
  const entries: Entry[] = [];
  const lists: ListMeta[] = [];
  for (const src of SOURCES) {
    try {
      const l = await loadList(src, cachedOnly);
      entries.push(...l.entries);
      lists.push(l.meta);
      failures.delete(src.list);
    } catch (err) {
      failures.set(src.list, err instanceof Error ? err.message : String(err));
      // A list we could not load this round stays as it was in the previous index.
      const prev = state?.lists.find((m) => m.list === src.list);
      if (prev && state) {
        lists.push(prev);
        entries.push(...state.index.entriesOf(src.list));
      }
    }
  }
  if (!lists.length) throw new Error(`no sanctions list could be loaded: ${[...failures.values()].join('; ')}`);
  const next = { index: new SanctionsIndex(entries), lists, version: (state?.version ?? 0) + 1, loadedAt: new Date().toISOString() };
  state = next;
  cache.clear();
  return next;
}

const cache = new Map<string, unknown>();
const MAX_CACHE = 2000;

const dateOf = (m: ListMeta) => m.published ?? m.fetched_at.slice(0, 10);
const listLabel = (m: ListMeta) => `${m.title} (${dateOf(m)})`;

function describe(h: Hit): string {
  // Every program the entry is designated under: a shortened list misstates the designation.
  const prog = h.entry.programs.join(', ');
  const via = h.by === 'address' ? `listed address ${h.matched_name}` : h.matched_name !== h.entry.name ? `listed as "${h.matched_name}"` : '';
  return `${h.entry.name}${[via, prog].filter(Boolean).length ? ` (${[via, prog].filter(Boolean).join('; ')})` : ''}`;
}

function hitJson(h: Hit, lists: ListMeta[]) {
  return {
    list: SHORT[h.entry.list],
    list_title: lists.find((m) => m.list === h.entry.list)?.title ?? h.entry.list,
    id: h.entry.id,
    listed_name: h.entry.name,
    matched_name: h.matched_name,
    type: h.entry.type,
    programs: h.entry.programs,
    score: h.score,
    matched_by: h.by === 'address' ? 'address' : h.weak ? 'weak_alias' : 'name',
  };
}

export function screenAnswer(rawName: string, s: State) {
  const name = rawName.trim();
  const hits = s.index.screen(name);
  const matches = hits.filter((h) => h.match);
  const possible = hits.filter((h) => !h.match).slice(0, 3);
  const checked = s.lists.map(listLabel);
  const checkedShort = s.lists.map((m) => `${SHORT[m.list]} ${dateOf(m)}`).join(', ');
  const best = hits[0]?.score ?? 0;
  let answer: string;
  let brief: string;
  if (matches.length) {
    const byList = new Map<ListId, Hit[]>();
    for (const h of matches) byList.set(h.entry.list, [...(byList.get(h.entry.list) ?? []), h]);
    const parts = [...byList.entries()].map(([l, hs]) => `${SHORT[l]}: ${hs.slice(0, 3).map(describe).join('; ')}${hs.length > 3 ? `; and ${hs.length - 3} more` : ''}`);
    answer = `Matched: "${name}" is on ${byList.size === 1 ? 'a sanctions list' : `${byList.size} sanctions lists`}. ${parts.join('. ')}. Lists checked: ${checkedShort}.`;
    brief = `Match: ${[...byList.keys()].map((l) => SHORT[l]).join(', ')}`.slice(0, 80);
  } else {
    const near = possible.length
      ? ` Closest listed names, not a match: ${possible.map((h) => `${h.matched_name} (${SHORT[h.entry.list]}, score ${h.score}${h.weak ? ', weak alias' : ''})`).join('; ')}.`
      : '';
    const single = !looksLikeAddress(name) && name.split(/\s+/).filter(Boolean).length === 1 && possible.some((h) => h.score >= 0.5)
      ? ' A single word is not enough to identify a listed person; give the full name to confirm.'
      : '';
    answer = `No match: "${name}" is not on the ${s.lists.length === SOURCES.length ? 'OFAC SDN, OFAC non-SDN, UN Security Council or UK sanctions lists' : s.lists.map((m) => SHORT[m.list]).join(', ')} (${s.lists.map((m) => `${SHORT[m.list]} ${dateOf(m)}`).join(', ')}).${near}${single}`;
    brief = `No match on ${s.lists.length} sanctions lists`;
  }
  return {
    answer,
    brief,
    name,
    matched: matches.length > 0,
    matches: matches.slice(0, 10).map((h) => hitJson(h, s.lists)),
    match_count: matches.length,
    possible_matches: possible.map((h) => hitJson(h, s.lists)),
    lists: checked,
    match_score: Math.min(1, best),
    source: s.lists.map((m) => m.publisher).filter((v, i, a) => a.indexOf(v) === i).join('; '),
    source_url: s.lists.map((m) => m.source_url).join(' '),
  };
}

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function buildSanctionsMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

  const screen = async (input: Record<string, unknown>, reply: { status: (n: number) => { send: (b: unknown) => unknown } }) => {
    const name = str(input.name ?? input.entity ?? input.query ?? input.address).trim();
    if (!name) {
      const message = 'name is required: a person, entity or crypto address to screen';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    if (Buffer.byteLength(name) > MAX_NAME_BYTES) {
      const message = `name is longer than ${MAX_NAME_BYTES} bytes`;
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    if (!state) {
      const message = 'the sanctions lists are still loading';
      return reply.status(503).send({ answer: `Not answered: ${message}. This is not a finding about the name.`, error: 'UPSTREAM_UNAVAILABLE', message });
    }
    const key = `${state.version}|${name.toLowerCase()}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const value = screenAnswer(name, state);
    cache.set(key, value);
    while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
    return value;
  };

  app.get('/screen', async (req, reply) => screen(req.query as Record<string, unknown>, reply));
  app.post('/screen', async (req, reply) => screen({ ...(req.query as object), ...((req.body as object) ?? {}) }, reply));
  app.get('/health', async () => ({
    ok: state !== null,
    intents: ['SANCTIONS_SCREENING_MATCH_GENERAL'],
    loaded_at: state?.loadedAt ?? null,
    names_indexed: state?.index.size ?? 0,
    lists: state?.lists ?? [],
    failures: Object.fromEntries(failures),
  }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildSanctionsMiner();
  const port = Number(process.env.SANCTIONS_MINER_PORT ?? 8796);
  const host = process.env.SANCTIONS_MINER_HOST ?? '127.0.0.1';
  await app.listen({ port, host });
  // Serve from the saved copies at once when there are any, then fetch fresh lists.
  try { await loadAll(true); app.log.info('sanctions lists loaded from the saved copies'); } catch { app.log.info('no saved copies yet'); }
  const refresh = async () => {
    try { const s = await loadAll(false); app.log.info({ lists: s.lists.map((m) => `${m.list}:${m.entries}:${dateOf(m)}`) }, 'sanctions lists refreshed'); }
    catch (err) { app.log.error({ err }, 'sanctions refresh failed'); }
  };
  await refresh();
  setInterval(() => void refresh(), REFRESH_MS).unref();
}
