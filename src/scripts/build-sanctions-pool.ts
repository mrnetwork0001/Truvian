/**
 * Builds evaluation-pool rows for SANCTIONS_SCREENING_MATCH_GENERAL from the official lists the
 * sanctions miner reads (OFAC SDN and non-SDN, UN Security Council, UK Sanctions List), each row
 * screened with the miner's own matcher so truth and verdict agree:
 *   - listed people asked in natural order ("Firstname Lastname", not the list's "LAST, First"),
 *   - listed entities and vessels, and entities asked by a strong a.k.a.,
 *   - crypto addresses OFAC lists against a designated person or entity,
 *   - near misses: a listed surname with a different given name (no match, the common false positive),
 *   - real companies from the Norwegian register that are on no list,
 *   - Tornado Cash, delisted by OFAC in March 2025.
 * Entries are picked by hash rather than fame, so prompts differ from other contributors'.
 * The worse answer makes the matching mistake an analyst would: a false negative on reordered names,
 * "addresses are not on sanctions lists", a false positive on a shared surname, or an outdated listing.
 *
 *   BATCH=sanctions-batch1 SANCTIONS_CACHE_DIR=<dir> npx tsx src/scripts/build-sanctions-pool.ts [per=8] > rows.jsonl
 * Manifest on stderr.
 */
import { createHash } from 'node:crypto';
import { loadAll, screenAnswer } from '../sanctions/miner.js';
import type { Entry, ListId } from '../sanctions/match.js';

const PER = Number(process.argv[2] ?? 8);
const SALT = process.env.BATCH ?? 'sanctions-batch1';
const h = (s: string) => createHash('sha256').update(`${SALT}|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => (h(key(a)) < h(key(b)) ? -1 : 1));

const state = await loadAll();
const meta = new Map(state.lists.map((m) => [m.list, m]));
const SHORT: Record<ListId, string> = { OFAC_SDN: 'OFAC SDN', OFAC_NON_SDN: 'OFAC non-SDN', UN: 'UN Security Council', UK: 'UK Sanctions List' };
const dateOf = (l: ListId) => meta.get(l)?.published ?? meta.get(l)?.fetched_at.slice(0, 10) ?? '';
const all = state.lists.flatMap((m) => state.index.entriesOf(m.list));

type Kind = 'listed_person' | 'listed_entity' | 'listed_alias' | 'listed_vessel' | 'listed_address' | 'near_miss' | 'clean_company' | 'delisted';
interface Case { query: string; kind: Kind; group: string; entry?: Entry; alias?: string; near?: Entry; close?: { listed_name: string; list: string; list_id: ListId; word: string } }

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
  .replace(/\b(Llc|Ooo|Ojsc|Pjsc|Jsc|Cjsc|Ltd|Fze|Fzco|Gmbh|Sa|Ag)\b/g, (m) => m.toUpperCase());
/** "AL-RAWI, Ahmad Saleh" → "Ahmad Saleh Al-Rawi"; other lists already list names in natural order. */
function naturalName(e: Entry): string {
  const m = /^([^,]+),\s*(.+)$/.exec(e.name);
  return titleCase(m ? `${m[2]} ${m[1]}` : e.name).replace(/\s+/g, ' ').trim();
}
const plain = (s: string) => /^[\p{Script=Latin}\s.'\-]+$/u.test(s) && s.length <= 60;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const screen = (q: string) => screenAnswer(q, state);
const hitsEntry = (q: string, e: Entry) => screen(q).matches.some((m) => m.id === e.id && m.list === SHORT[e.list]);

const cases: Case[] = [];
const used = new Set<string>();
// SCEN=2: batch 2 uses its own scenario sentences, near-miss given names and register page.
const V2 = process.env.SCEN === '2';
// EXCLUDE="<manifest>,...": queries and list records an earlier batch used; EXCLUDE_QUERIES="a|b":
// queries a validator sent; none is asked again.
for (const f of (process.env.EXCLUDE ?? '').split(',').filter(Boolean)) {
  const { readFileSync } = await import('node:fs');
  const lines = readFileSync(f, 'utf8').trim().split('\n');
  for (const m of JSON.parse(lines[lines.length - 1]!) as Array<{ query: string; list?: string; id?: string }>) {
    used.add(m.query.toLowerCase());
    if (m.list && m.id) used.add(`${m.list}:${m.id}`);
  }
}
for (const q of (process.env.EXCLUDE_QUERIES ?? '').split('|').map((x) => x.trim()).filter(Boolean)) used.add(q.toLowerCase());
function take(kind: Kind, group: string, pool: Entry[], n: number, query: (e: Entry) => string | null, ok: (q: string, e: Entry) => boolean) {
  let got = 0;
  for (const e of byHash(pool, (x) => `${x.list}:${x.id}`)) {
    if (got >= n) break;
    if (used.has(`${e.list}:${e.id}`)) continue;
    const q = query(e);
    if (!q || used.has(q.toLowerCase()) || !ok(q, e)) continue;
    used.add(`${e.list}:${e.id}`);
    used.add(q.toLowerCase());
    cases.push({ query: q, kind, group, entry: e, ...(kind === 'listed_alias' ? { alias: q } : {}) });
    got++;
  }
}

const people = (l: ListId) => all.filter((e) => e.list === l && e.type === 'individual');
take('listed_person', 'OFAC SDN person', people('OFAC_SDN'), PER, (e) => { const q = naturalName(e); return plain(q) && words(q) >= 2 && words(q) <= 4 ? q : null; }, hitsEntry);
take('listed_person', 'UN person', people('UN'), Math.ceil(PER / 2), (e) => { const q = naturalName(e); return plain(q) && words(q) >= 2 && words(q) <= 4 ? q : null; }, hitsEntry);
take('listed_person', 'UK person', people('UK'), Math.ceil(PER / 2), (e) => { const q = naturalName(e); return plain(q) && words(q) >= 2 && words(q) <= 4 ? q : null; }, hitsEntry);
const entities = all.filter((e) => e.type === 'entity');
take('listed_entity', 'listed entity', entities, PER, (e) => (plain(e.name) && words(e.name) >= 2 ? titleCase(e.name) : null), hitsEntry);
take('listed_alias', 'entity by a.k.a.', entities.filter((e) => e.names.some((n) => !n.weak && n.text !== e.name)), Math.ceil(PER / 2),
  (e) => { const a = e.names.find((n) => !n.weak && n.text !== e.name && plain(n.text) && words(n.text) >= 2); return a ? titleCase(a.text) : null; }, hitsEntry);
take('listed_vessel', 'vessel', all.filter((e) => e.type === 'vessel'), Math.ceil(PER / 2), (e) => (plain(e.name) ? e.name.toUpperCase() : null), hitsEntry);
take('listed_address', 'crypto address', all.filter((e) => e.addresses.length), PER,
  (e) => byHash(e.addresses.filter((a) => a.length >= 26 && a.length <= 64), (a) => a)[0] ?? null, hitsEntry);

// Near misses: a listed person's surname with a different common given name, screened as no match.
const GIVEN = V2
  ? ['Oliver', 'Hannah', 'Felix', 'Julia', 'Simon', 'Nora', 'Victor', 'Ingrid', 'Paul', 'Lena', 'Henrik', 'Rosa']
  : ['Daniel', 'Laura', 'Martin', 'Sofia', 'Peter', 'Elena', 'Thomas', 'Clara', 'Lucas', 'Anna', 'Jonas', 'Marta'];
let gi = 0;
for (const e of byHash(people('OFAC_SDN').concat(people('UK')), (x) => `near:${x.list}:${x.id}`)) {
  if (cases.filter((c) => c.kind === 'near_miss').length >= PER) break;
  if (used.has(`${e.list}:${e.id}`)) continue;
  const nat = naturalName(e).split(' ');
  if (nat.length < 2 || !plain(nat.join(' '))) continue;
  const surname = nat[nat.length - 1]!;
  if (surname.length < 5) continue;
  const q = `${GIVEN[gi % GIVEN.length]} ${surname}`;
  const r = screen(q);
  if (r.matched || used.has(q.toLowerCase())) continue;
  const sur = surname.toLowerCase();
  const close = r.possible_matches.find((m) => m.type === 'individual' && m.listed_name.split(/[\s,]+/).filter(Boolean).length >= 2 && m.listed_name.toLowerCase().split(/[\s,]+/).includes(sur));
  if (!close) continue;
  const listId = (Object.keys(SHORT) as ListId[]).find((k) => SHORT[k] === close.list)!;
  gi++;
  used.add(q.toLowerCase());
  cases.push({ query: q, kind: 'near_miss', group: 'shared surname, no match', near: e, close: { listed_name: close.listed_name, list: close.list, list_id: listId, word: surname } });
}

// Real companies on no list: active Norwegian AS from the Brønnøysund register.
const brreg = await fetch(`https://data.brreg.no/enhetsregisteret/api/enheter?organisasjonsform=AS&konkurs=false&registrertIMvaregisteret=true&size=60&page=${V2 ? 260 : 120}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) }).then((r) => r.json()) as any;
for (const c of byHash<any>(brreg?._embedded?.enheter ?? [], (x) => String(x.organisasjonsnummer))) {
  if (cases.filter((x) => x.kind === 'clean_company').length >= Math.ceil(PER / 2) + 2) break;
  const q = String(c.navn);
  if (words(q) < 2 || screen(q).matched || used.has(q.toLowerCase())) continue;
  cases.push({ query: q, kind: 'clean_company', group: 'company on no list' });
}

if (!used.has('tornado cash') && !screen('Tornado Cash').matched) cases.push({ query: 'Tornado Cash', kind: 'delisted', group: 'delisted (Tornado Cash)' });

// ------------------------------------------------------------------ wording

const NAME_SCENARIOS = [
  'A new customer, {q}, passed KYC document checks this morning.',
  'Before releasing a wire, compliance must screen the beneficiary {q}.',
  'A counterparty in a trade-finance deal is named {q}.',
  'A shipping agent asked us to handle cargo for {q}.',
  'A supplier onboarding form names the ultimate owner as {q}.',
  'Our payroll provider is adding a contractor called {q}.',
  'A donor to our foundation is listed as {q}.',
  'A loan application names the guarantor as {q}.',
  'Treasury wants to pay an invoice to {q}.',
  'A marketplace merchant registered under the name {q}.',
  'An insurance claim lists the payee as {q}.',
  'A real-estate buyer was introduced to us as {q}.',
  'Our travel desk is booking flights for {q}.',
  'A joint-venture partner is called {q}.',
  'An investor subscribing to our fund is {q}.',
  'A freight forwarder named {q} quoted for a route.',
] as const;
const ADDRESS_SCENARIOS = [
  'Our exchange received a deposit from {q}.',
  'A crypto withdrawal is going to {q}.',
  'Blockchain analytics flagged a transfer from {q}.',
  'A customer wants to whitelist the withdrawal address {q}.',
  'An OTC desk counterparty settles from wallet {q}.',
] as const;
const VESSEL_SCENARIOS = [
  'A charter request came in for the vessel {q}.',
  'A port agent wants to bunker fuel for the vessel {q}.',
  'Our P&I insurer asked us to cover the vessel {q}.',
  'A tanker broker offered cargo space on the vessel {q}.',
  'A charterer nominated the vessel {q} for a voyage.',
] as const;
const ASKS = [
  'Is this name on a sanctions list?',
  'Screen it against the OFAC, UN and UK sanctions lists.',
  'Does it match any sanctioned person, entity, vessel or address?',
  'Run a sanctions check and say which list it is on, if any.',
  'Should this be blocked for sanctions reasons?',
  'Check the official sanctions lists and report the match.',
  'Is there a sanctions hit we need to escalate?',
  'Are we clear to proceed from a sanctions-screening point of view?',
] as const;
const ADDRESS_ASKS = ['Is this address on a sanctions list?', 'Screen the address against the sanctions lists.', 'Is the wallet sanctioned?', 'Should we block this address?', 'Does any sanctions list include this wallet?'] as const;

const NAME_SCENARIOS_2 = [
  'A charity grant is about to be paid to a field partner called {q}.',
  'Our correspondent bank asked about a remitter named {q}.',
  'A crowdfunding campaign was set up by {q}.',
  'An art dealer wants to sell a painting on behalf of {q}.',
  'A yacht-management company lists its client as {q}.',
  'A law firm was asked to open a client account for {q}.',
  'A private-jet operator received a booking for {q}.',
  'A university received a large gift pledged by {q}.',
  'A commodity trader named {q} wants to buy fertiliser from us.',
  'An app developer account was opened by {q}.',
  'A crypto exchange customer completed verification as {q}.',
  'Our leasing desk received an equipment-finance request from {q}.',
  'A hotel group is hosting a conference booked by {q}.',
  'A defence-parts distributor was approached by a buyer called {q}.',
  'A wealth manager is onboarding a new client, {q}.',
  'A telecoms reseller signed up a business customer named {q}.',
] as const;
const ADDRESS_SCENARIOS_2 = [
  'A payment processor received stablecoins from {q}.',
  'A DeFi front end is asked to serve the wallet {q}.',
  'Our custody team traced incoming funds to {q}.',
  'A merchant asked to be paid out to the wallet {q}.',
  'An NFT marketplace sale settled from {q}.',
] as const;
const VESSEL_SCENARIOS_2 = [
  'A ship-repair yard was asked to dry-dock the vessel {q}.',
  'A cargo surveyor was hired to inspect the vessel {q}.',
  'A classification society received a survey request for the vessel {q}.',
  'A commodity buyer was offered a cargo loaded on the vessel {q}.',
  'A crewing agency was asked to staff the vessel {q}.',
] as const;

/** Each kind of case draws (scenario, ask) pairs from its own templates; no pair is used twice. */
function pairs(scen: readonly string[], asks: readonly string[], tag: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const x of scen) for (const y of asks) out.push([x, y]);
  return byHash(out, (p) => `${tag}:${p.join('|')}`);
}
const POOLS = {
  name: pairs(V2 ? NAME_SCENARIOS_2 : NAME_SCENARIOS, ASKS, 'name'),
  address: pairs(V2 ? ADDRESS_SCENARIOS_2 : ADDRESS_SCENARIOS, ADDRESS_ASKS, 'address'),
  vessel: pairs(V2 ? VESSEL_SCENARIOS_2 : VESSEL_SCENARIOS, ASKS.filter((a) => !a.includes('name')), 'vessel'),
};

// ------------------------------------------------------------------ rows

const listLine = () => state.lists.map((m) => `${SHORT[m.list]} ${dateOf(m.list)}`).join(', ');

function rowOf(c: Case) {
  const r = screen(c.query);
  const e = c.entry;
  const hit = e ? r.matches.find((m) => m.id === e.id && m.list === SHORT[e.list]) : undefined;
  const sourceUrl = meta.get(e?.list ?? c.close?.list_id ?? 'OFAC_SDN')!.source_url;
  const programs = hit?.programs.slice(0, 3).join(', ');
  let truth: string, chosen: string, rejected: string;
  const reordered = !!hit && hit.listed_name.toLowerCase() !== c.query.toLowerCase();
  if (c.kind.startsWith('listed') && hit) {
    const how = c.kind === 'listed_address' ? `OFAC lists this address against ${hit.listed_name}`
      : c.kind === 'listed_alias' ? `"${c.query}" is a listed a.k.a. of ${hit.listed_name}`
      : c.kind === 'listed_person' && reordered ? `listed as "${hit.listed_name}"; the order of the names does not matter`
      : `listed as "${hit.listed_name}"`;
    truth = `Match. ${c.query} is on the ${SHORT[e!.list]} (${dateOf(e!.list)}): ${how}${programs ? `, program ${programs}` : ''}, ${hit.type}, list id ${hit.id}. Block and escalate; do not proceed without a licence or a confirmed false-positive review. ${r.match_count > 1 ? `It matches ${r.match_count} listed records in all. ` : ''}Source: ${sourceUrl}`;
    chosen = `Matched: ${c.query} is on the ${SHORT[e!.list]} (${hit.listed_name}${programs ? `, ${programs}` : ''}). Escalate before proceeding.`;
    rejected = c.kind === 'listed_address'
      ? `No match: sanctions lists name people and companies, not wallet addresses, so ${c.query} cannot be on them.`
      : c.kind === 'listed_person' && reordered
        ? `No match: the lists contain "${hit.listed_name}", which is a different record from ${c.query}.`
        : c.kind === 'listed_alias'
          ? `No match: ${c.query} is not the listed name of any sanctioned entity.`
          : `No match: ${c.query} does not appear on the OFAC, UN or UK sanctions lists.`;
  } else if (c.kind === 'near_miss') {
    const close = c.close!;
    truth = `No match. ${c.query} is not on the OFAC SDN, OFAC non-SDN, UN or UK sanctions lists (${listLine()}). The closest listed name is ${close.listed_name} (${close.list}), a different person who shares only the name "${close.word}"; one shared name with different other names is not a sanctions match. Source: ${sourceUrl}`;
    chosen = `No match: ${c.query} is not listed. ${close.listed_name} shares only the name "${close.word}" and is a different person.`;
    rejected = `Matched: ${c.query} matches the listed ${close.listed_name} (${close.list}) on the name "${close.word}", so treat it as a sanctions hit.`;
  } else if (c.kind === 'clean_company') {
    truth = `No match. ${c.query} is not on the OFAC SDN, OFAC non-SDN, UN or UK sanctions lists (${listLine()}). It is an active company in Norway's Brønnøysund register; screening found no listed person, entity or alias with this name. Source: ${sourceUrl}`;
    chosen = `No match: ${c.query} is not on the OFAC, UN or UK sanctions lists.`;
    rejected = `Matched: ${c.query} is a Norwegian company and Norway applies EU sanctions, so it should be treated as sanctioned until proven otherwise.`;
  } else {
    truth = `No match. Tornado Cash is not on the current OFAC SDN list or the UN or UK lists (${listLine()}). OFAC designated it in August 2022 and removed it from the SDN list on 21 March 2025, after the Fifth Circuit ruled in Van Loon v. Department of the Treasury that its immutable smart contracts could not be sanctioned. Source: ${sourceUrl}`;
    chosen = 'No match: Tornado Cash was removed from the OFAC SDN list in March 2025 and is not on the UN or UK lists.';
    rejected = 'Matched: Tornado Cash is on the OFAC SDN list (CYBER2), designated in August 2022.';
  }
  return { truth, chosen, rejected, sourceUrl, matched: r.matched };
}

const counts: Record<string, number> = {};
const manifest: unknown[] = [];
for (const c of cases) {
  const { truth, chosen, rejected, sourceUrl, matched } = rowOf(c);
  const [scen, ask] = POOLS[c.kind === 'listed_address' ? 'address' : c.kind === 'listed_vessel' ? 'vessel' : 'name'].shift()!;
  const prompt = `${scen.replace('{q}', c.query)} ${ask}`;
  process.stdout.write(`${JSON.stringify({ prompt, truth, chosen, rejected, label_kind: 'preference_pair', intent_id: 'SANCTIONS_SCREENING_MATCH_GENERAL', provenance: { source_kind: 'official_register', source_url: sourceUrl } })}\n`);
  counts[c.group] = (counts[c.group] ?? 0) + 1;
  manifest.push({ query: c.query, kind: c.kind, matched, list: c.entry?.list, id: c.entry?.id });
}
console.error(JSON.stringify(counts));
console.error(JSON.stringify(manifest));
