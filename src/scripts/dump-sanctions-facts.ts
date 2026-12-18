/**
 * Facts for evaluator-adapter training on SANCTIONS_SCREENING_MATCH: screens many queries with the
 * sanctions miner's own matcher (OFAC SDN and non-SDN, UN, UK) and writes one JSON line per query
 * with the verdict and the listed records behind it. evaluator/adapter-ref/gen_sanctions.py turns
 * these facts into preference pairs. Queries are picked with their own salt and every query in the
 * evaluation-pool batch (evaluator/pool-registry/sanctions-batch1.jsonl) is left out, so no pool
 * row's question is trained on.
 *
 *   SANCTIONS_CACHE_DIR=<dir> npx tsx src/scripts/dump-sanctions-facts.ts [per-kind=150] > facts.jsonl
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { loadAll, screenAnswer } from '../sanctions/miner.js';
import type { Entry, ListId } from '../sanctions/match.js';

const PER = Number(process.argv[2] ?? 150);
const h = (s: string) => createHash('sha256').update(`adapter-train-v1|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => (h(key(a)) < h(key(b)) ? -1 : 1));

const poolFile = new URL('../../evaluator/pool-registry/sanctions-batch1.jsonl', import.meta.url);
const poolText = existsSync(poolFile) ? readFileSync(poolFile, 'utf8').toLowerCase() : '';

const state = await loadAll();
const all = state.lists.flatMap((m) => state.index.entriesOf(m.list));
const meta = new Map(state.lists.map((m) => [m.list, m]));
const dateOf = (l: ListId) => meta.get(l)?.published ?? meta.get(l)?.fetched_at.slice(0, 10) ?? '';

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
  .replace(/\b(Llc|Ooo|Ojsc|Pjsc|Jsc|Cjsc|Ltd|Fze|Fzco|Gmbh|Sa|Ag)\b/g, (m) => m.toUpperCase());
const naturalName = (e: Entry) => {
  const m = /^([^,]+),\s*(.+)$/.exec(e.name);
  return titleCase(m ? `${m[2]} ${m[1]}` : e.name).replace(/\s+/g, ' ').trim();
};
const plain = (s: string) => /^[\p{Script=Latin}\s.'\-&,]+$/u.test(s) && s.length <= 70;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const seen = new Set<string>();
const out: object[] = [];

function emit(kind: string, query: string, extra: object = {}) {
  const k = query.toLowerCase();
  if (seen.has(k) || poolText.includes(k)) return false;
  const r = screenAnswer(query, state);
  seen.add(k);
  out.push({ kind, query, matched: r.matched, match_count: r.match_count, matches: r.matches.slice(0, 3),
    possible: r.possible_matches.slice(0, 2), lists: state.lists.map((m) => ({ list: m.list, date: dateOf(m.list) })), ...extra });
  return true;
}

function take(kind: string, pool: Entry[], n: number, q: (e: Entry) => string | null, want: boolean) {
  let got = 0;
  for (const e of byHash(pool, (x) => `${kind}:${x.list}:${x.id}`)) {
    if (got >= n) break;
    const query = q(e);
    if (!query) continue;
    const r = screenAnswer(query, state);
    if (r.matched !== want) continue;
    if (emit(kind, query, { entry: { list: e.list, id: e.id, name: e.name, type: e.type, programs: e.programs } })) got++;
  }
}

const people = (l: ListId) => all.filter((e) => e.list === l && e.type === 'individual');
const entities = all.filter((e) => e.type === 'entity');
for (const l of ['OFAC_SDN', 'UN', 'UK'] as ListId[]) {
  take('listed_person', people(l), l === 'OFAC_SDN' ? PER : Math.ceil(PER / 2), (e) => { const q = naturalName(e); return plain(q) && words(q) >= 2 && words(q) <= 4 ? q : null; }, true);
}
take('listed_person_list_order', people('OFAC_SDN'), Math.ceil(PER / 2), (e) => (plain(e.name) && e.name.includes(',') ? e.name : null), true);
take('listed_entity', entities, PER, (e) => (plain(e.name) && words(e.name) >= 2 ? titleCase(e.name) : null), true);
take('listed_alias', entities.filter((e) => e.names.some((n) => !n.weak && n.text !== e.name)), Math.ceil(PER / 2),
  (e) => { const a = e.names.find((n) => !n.weak && n.text !== e.name && plain(n.text) && words(n.text) >= 2); return a ? titleCase(a.text) : null; }, true);
take('listed_vessel', all.filter((e) => e.type === 'vessel'), Math.ceil(PER / 2), (e) => (plain(e.name) ? e.name.toUpperCase() : null), true);
take('listed_address', all.filter((e) => e.addresses.length), Math.ceil(PER / 2), (e) => e.addresses[0] ?? null, true);

// Near misses: a listed surname with another given name; no match, but a listed record shares the surname.
const GIVEN = ['Daniel', 'Maria', 'Ahmed', 'Olga', 'Peter', 'Fatima', 'Sergei', 'Laura', 'Hassan', 'Elena', 'Michael', 'Yusuf',
  'Anna', 'Ivan', 'Sofia', 'Omar', 'Thomas', 'Leila', 'Viktor', 'Grace', 'Kenji', 'Amira', 'Paolo', 'Nadia', 'George', 'Irina'];
let near = 0;
for (const e of byHash(people('OFAC_SDN').concat(people('UK'), people('UN')), (x) => `near:${x.list}:${x.id}`)) {
  if (near >= PER) break;
  const n = naturalName(e).split(' ');
  const surname = n[n.length - 1];
  if (!plain(surname) || surname.length < 4) continue;
  const q = `${GIVEN[parseInt(h(e.id).slice(0, 6), 16) % GIVEN.length]} ${surname}`;
  const r = screenAnswer(q, state);
  if (r.matched || !r.possible_matches.length) continue;
  if (emit('near_miss', q, { near_of: { list: e.list, id: e.id, name: e.name, programs: e.programs } })) near++;
}

// Clean names: ordinary people and companies on no list.
const FIRST = ['James', 'Priya', 'Lucas', 'Chloe', 'Mateo', 'Hannah', 'Arjun', 'Ingrid', 'Tomasz', 'Aisha', 'Noah', 'Emma', 'Liam',
  'Sakura', 'Diego', 'Freya', 'Kwame', 'Lena', 'Rafael', 'Mei', 'Oscar', 'Zara', 'Henrik', 'Camila', 'Felix', 'Nina', 'Samuel', 'Ines'];
const LAST = ['Whitfield', 'Okonkwo', 'Lindqvist', 'Moreau', 'Kowalczyk', 'Tanaka', 'Fernandes', 'Brennan', 'Haugland', 'Rossetti',
  'Achterberg', 'Nakamura', 'Delacroix', 'Pemberton', 'Szabo', 'Halvorsen', 'Castellano', 'Mbeki', 'Varga', 'Ellison', 'Kristiansen',
  'Oyelaran', 'Bergstrom', 'Ashworth', 'Quintero', 'Lefebvre', 'Novak', 'Thorsen', 'Gallagher', 'Wiśniewski'];
const STEMS = ['Northwind', 'Bluefjord', 'Aster', 'Granite Peak', 'Silverline', 'Harbor & Vale', 'Kestrel', 'Meridian', 'Oakridge',
  'Lumen', 'Copperleaf', 'Brightwater', 'Solstice', 'Fernhill', 'Ironbridge', 'Clearwave', 'Redwood', 'Tidewater', 'Alder', 'Summit'];
const TAILS = ['Logistics Ltd', 'Trading GmbH', 'Packaging AS', 'Software Inc.', 'Foods B.V.', 'Textiles S.r.l.', 'Marine Services LLC',
  'Components Oy', 'Analytics Pte. Ltd.', 'Freight S.A.', 'Agro AB', 'Medical Supplies Ltd'];
let clean = 0;
for (let i = 0; clean < PER && i < 5000; i++) {
  const x = parseInt(h(`clean:${i}`).slice(0, 8), 16);
  const q = i % 2 ? `${FIRST[x % FIRST.length]} ${LAST[(x >> 8) % LAST.length]}` : `${STEMS[x % STEMS.length]} ${TAILS[(x >> 8) % TAILS.length]}`;
  const r = screenAnswer(q, state);
  if (r.matched) continue;
  if (emit(i % 2 ? 'clean_person' : 'clean_company', q)) clean++;
}

for (const o of out) process.stdout.write(JSON.stringify(o) + '\n');
const counts: Record<string, number> = {};
for (const o of out as { kind: string }[]) counts[o.kind] = (counts[o.kind] ?? 0) + 1;
console.error(JSON.stringify({ total: out.length, counts, lists: state.lists.map((m) => `${m.list} ${dateOf(m.list)}`) }));
