/**
 * Builds evaluation-pool rows for MACRO_ECONOMIC_INDICATOR_GENERAL (the unemployment rate, World
 * Bank SL.UEM.TOTL.ZS, modeled ILO estimate).
 *
 * Values come from the World Bank's own WDI bulk files (CSV, one per series), because the World
 * Bank's JSON API answers a cold series in 80 s or more. Every case is then checked against the
 * World Bank JSON API (with a long timeout) and then the macro miner's live answer
 * (truth.truvian.xyz/macro): a case either contradicts is dropped; a check that does not answer
 * is recorded in the manifest.
 *
 * Cases, each with the mistake it invites as the worse answer:
 *   - national:  the country's own survey (SL.UEM.TOTL.NE.ZS) differs from the modeled ILO value;
 *                worse answer quotes the national estimate,
 *   - year:      the asked year's value differs from the year before; worse answer gives the
 *                previous year's value for the asked year,
 *   - youth:     worse answer gives youth unemployment (ages 15-24, SL.UEM.1524.ZS) as the total,
 *   - pre1991:   a year before the modeled series starts (1991); worse answer gives the 1991 value
 *                for the asked year,
 *   - no_series: a country the World Bank publishes no modeled estimate for; worse answer invents
 *                a number,
 *   - aggregate: a region or group (euro area, EU, world, ...); worse answer gives a member
 *                country's value.
 *
 *   curl -L -o X.zip 'https://api.worldbank.org/v2/en/indicator/<CODE>?downloadformat=csv'   (each of the three codes, unzipped into WB_CSV_DIR)
 *   BATCH=macro-batch2 AVOID=macro-batch1:33 (batch 1's 33 rows) uses wording pairs batch 1 did not use.
 *   WB_CSV_DIR=… BATCH=macro-batch1 npx tsx src/scripts/build-macro-pool.ts > evaluator/pool-registry/macro-batch1.jsonl 2> evaluator/pool-registry/macro-batch1.manifest.local
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SALT = process.env.BATCH ?? 'macro-batch1';
const DIR = process.env.WB_CSV_DIR;
if (!DIR) throw new Error('WB_CSV_DIR is not set');
const MINER = 'https://truth.truvian.xyz/macro/indicator';
const h = (s: string) => createHash('sha256').update(`${SALT}|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => h(key(a)).localeCompare(h(key(b))));
const f2 = (v: number) => String(Number(v.toFixed(2))); // the World Bank's own display precision is one or two decimals
const IND_NAME = 'Unemployment, total (% of total labor force) (modeled ILO estimate)';

// ------------------------------------------------------------------ data

function csvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

interface Table { updated: string; names: Map<string, string>; rows: Map<string, Map<number, number>> }
function load(code: string): Table {
  const files = readdirSync(DIR!, { recursive: true }) as string[];
  const f = files.find((x) => x.endsWith('.csv') && x.split('/').pop()!.startsWith(`API_${code}_`));
  if (!f) throw new Error(`no WDI CSV for ${code} in ${DIR}`);
  const lines = readFileSync(join(DIR!, f), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  const updated = csvLine(lines.find((l) => l.startsWith('"Last Updated Date"'))!)[1]!;
  const hi = lines.findIndex((l) => l.startsWith('"Country Name"'));
  const header = csvLine(lines[hi]!);
  const names = new Map<string, string>();
  const rows = new Map<string, Map<number, number>>();
  for (const l of lines.slice(hi + 1)) {
    if (!l.trim()) continue;
    const c = csvLine(l);
    if (c[3] !== code) throw new Error(`unexpected indicator ${c[3]} in ${f}`);
    names.set(c[1]!, c[0]!);
    const m = new Map<number, number>();
    for (let i = 4; i < header.length; i++) if (c[i]) m.set(Number(header[i]), Number(c[i]));
    rows.set(c[1]!, m);
  }
  return { updated, names, rows };
}
const TOTAL = load('SL.UEM.TOTL.ZS');
const NATIONAL = load('SL.UEM.TOTL.NE.ZS');
const YOUTH = load('SL.UEM.1524.ZS');
const val = (t: Table, iso3: string, year: number) => t.rows.get(iso3)?.get(year) ?? null;
const urlOf = (iso3: string) => `https://data.worldbank.org/indicator/SL.UEM.TOTL.ZS?locations=${iso3}`;

type Kind = 'national' | 'year' | 'youth' | 'pre1991' | 'no_series' | 'aggregate';
const QUOTA: Record<Kind, number> = { national: 9, year: 9, youth: 8, pre1991: 5, no_series: 3, aggregate: 6 };

// Country names as a person might write them, with the World Bank code.
const COUNTRIES: Array<[string, string]> = [
  ['Germany', 'DEU'], ['Spain', 'ESP'], ['Greece', 'GRC'], ['South Africa', 'ZAF'], ['Brazil', 'BRA'], ['Japan', 'JPN'], ['the Republic of Korea', 'KOR'],
  ['Türkiye', 'TUR'], ['Viet Nam', 'VNM'], ['Poland', 'POL'], ['Chile', 'CHL'], ['Colombia', 'COL'], ['Mexico', 'MEX'], ['Indonesia', 'IDN'],
  ['the Philippines', 'PHL'], ['Nigeria', 'NGA'], ['Kenya', 'KEN'], ['Egypt', 'EGY'], ['Morocco', 'MAR'], ['Pakistan', 'PAK'], ['Bangladesh', 'BGD'],
  ['Sweden', 'SWE'], ['Finland', 'FIN'], ['Ireland', 'IRL'], ['Portugal', 'PRT'], ['Italy', 'ITA'], ['Canada', 'CAN'], ['Australia', 'AUS'],
  ['New Zealand', 'NZL'], ['Argentina', 'ARG'], ['Peru', 'PER'], ['Ukraine', 'UKR'], ['Kazakhstan', 'KAZ'], ['Saudi Arabia', 'SAU'], ['Iran', 'IRN'],
  ['Thailand', 'THA'], ['Malaysia', 'MYS'], ['Czechia', 'CZE'], ['Hungary', 'HUN'], ['Romania', 'ROU'], ["Côte d'Ivoire", 'CIV'], ['Ghana', 'GHA'],
  ['Ethiopia', 'ETH'], ['Tunisia', 'TUN'], ['Jordan', 'JOR'], ['Bosnia and Herzegovina', 'BIH'], ['North Macedonia', 'MKD'], ['Armenia', 'ARM'],
  ['Georgia', 'GEO'], ['Sri Lanka', 'LKA'], ['Ecuador', 'ECU'], ['Bolivia', 'BOL'], ['Uruguay', 'URY'], ['Croatia', 'HRV'], ['Lithuania', 'LTU'],
  ['Mongolia', 'MNG'], ['Namibia', 'NAM'], ['Botswana', 'BWA'], ['Algeria', 'DZA'], ['Nepal', 'NPL'], ['France', 'FRA'], ['Austria', 'AUT'],
  ['Denmark', 'DNK'], ['Norway', 'NOR'], ['the Netherlands', 'NLD'], ['Belgium', 'BEL'], ['Slovakia', 'SVK'], ['Bulgaria', 'BGR'], ['Serbia', 'SRB'],
  ['Albania', 'ALB'], ['Latvia', 'LVA'], ['Estonia', 'EST'], ['Slovenia', 'SVN'], ['Israel', 'ISR'], ['Lebanon', 'LBN'], ['Oman', 'OMN'],
  ['Paraguay', 'PRY'], ['Honduras', 'HND'], ['Guatemala', 'GTM'], ['Jamaica', 'JAM'], ['the Dominican Republic', 'DOM'], ['Costa Rica', 'CRI'],
  ['Panama', 'PAN'], ['Tanzania', 'TZA'], ['Uganda', 'UGA'], ['Zambia', 'ZMB'], ['Senegal', 'SEN'], ['Cameroon', 'CMR'], ['Cambodia', 'KHM'], ['Kyrgyzstan', 'KGZ'],
];
const NO_SERIES: Array<[string, string]> = [['Andorra', 'AND'], ['Monaco', 'MCO'], ['Liechtenstein', 'LIE'], ['San Marino', 'SMR'], ['Palau', 'PLW'], ['the Marshall Islands', 'MHL']];
const AGGREGATES: Array<[string, string, string]> = [
  ['the euro area', 'EMU', 'DEU'], ['the European Union', 'EUU', 'FRA'], ['the world as a whole', 'WLD', 'CHN'], ['Sub-Saharan Africa', 'SSF', 'NGA'],
  ['Latin America & Caribbean', 'LCN', 'BRA'], ['South Asia', 'SAS', 'IND'], ['the OECD members', 'OED', 'USA'], ['the Arab World', 'ARB', 'EGY'],
];

// EXCLUDE_KEYS="DEU:2003,AND:*,...": country-year pairs (or whole countries) an earlier batch or a
// validator ask already used; skipped here so no question repeats.
const EXCL = new Set((process.env.EXCLUDE_KEYS ?? '').split(',').map((x) => x.trim()).filter(Boolean));
const excluded = (iso3: string, year: number) => EXCL.has(`${iso3}:${year}`) || EXCL.has(`${iso3}:*`);

interface Case { kind: Kind; country: string; year: number; iso3: string; name: string; value: number | null; wrong: number | null; answer: string; url: string; updated: string; miner?: string }
const cases: Case[] = [];
const have = (k: Kind) => cases.filter((c) => c.kind === k).length;

/** The miner's answer wording (src/macro/indicator.ts), for a year with a value. */
function answerOf(iso3: string, year: number, v: number): string {
  const name = TOTAL.names.get(iso3)!;
  const nat = val(NATIONAL, iso3, year);
  const natNote = nat != null && Math.abs(nat - v) >= 0.05 ? ` The national estimate (SL.UEM.TOTL.NE.ZS) for ${year} is ${f2(nat)}%, from the country's own survey; the modeled ILO estimate above is the comparable series.` : '';
  return `${name} (${iso3}): ${f2(v)}% in ${year} (${IND_NAME}, World Bank indicator SL.UEM.TOTL.ZS). Source: World Bank World Development Indicators, updated ${TOTAL.updated}.${natNote}`;
}

const kindsCycle: Kind[] = ['national', 'year', 'youth'];
for (const [n, [country, iso3]] of byHash(COUNTRIES, (x) => x[0]).entries()) {
  if (have('national') >= QUOTA.national && have('year') >= QUOTA.year && have('youth') >= QUOTA.youth && have('pre1991') >= QUOTA.pre1991) break;
  const name = TOTAL.names.get(iso3);
  if (!name) { console.error(`skip ${country}: ${iso3} not in the file`); continue; }
  const want: Kind = have('pre1991') < QUOTA.pre1991 && n % 5 === 4 ? 'pre1991' : kindsCycle[n % 3]!;
  if (want !== 'pre1991' && have(want) >= QUOTA[want]) continue;
  // National estimates in the current WDI release equal the modeled value for recent years and
  // differ for older ones, so national cases look at 1995-2004 and the others at 1995-2024.
  const year = want === 'pre1991' ? 1980 + (parseInt(h(country).slice(0, 4), 16) % 11) : want === 'national' ? 1995 + (parseInt(h(country).slice(4, 8), 16) % 10) : 1995 + (parseInt(h(country).slice(0, 4), 16) % 30); // 1995-2024
  if (excluded(iso3, year)) { console.error(`skip ${country} ${year}: used before`); continue; }
  const v = val(TOTAL, iso3, year);
  const base = { country, year, iso3, name, url: urlOf(iso3), updated: TOTAL.updated };
  if (want === 'pre1991') {
    const first = val(TOTAL, iso3, 1991);
    if (v != null || val(TOTAL, iso3, 1990) != null || first == null) { console.error(`skip ${country} ${year}: series does not start in 1991`); continue; }
    const nat = val(NATIONAL, iso3, year);
    cases.push({ ...base, kind: want, value: null, wrong: first, answer: `The World Bank's modeled ILO estimate (SL.UEM.TOTL.ZS) has no value for ${name} in ${year}: the series starts in 1991, at ${f2(first)}%.${nat != null ? ` The national estimate from the country's own statistics (SL.UEM.TOTL.NE.ZS) for ${year} is ${f2(nat)}%.` : ''} Source: World Bank WDI, updated ${TOTAL.updated}.` });
    continue;
  }
  if (v == null) { console.error(`skip ${country} ${year}: no value`); continue; }
  let wrong: number | null = null;
  if (want === 'national') {
    const nat = val(NATIONAL, iso3, year);
    if (nat == null || Math.abs(nat - v) < 0.3) { console.error(`skip ${country} ${year}: national close or absent`); continue; }
    wrong = nat;
  } else if (want === 'year') {
    const prev = val(TOTAL, iso3, year - 1);
    if (prev == null || Math.abs(prev - v) < 0.2) { console.error(`skip ${country} ${year}: previous year too close`); continue; }
    wrong = prev;
  } else {
    const youth = val(YOUTH, iso3, year);
    if (youth == null || youth - v < 1) { console.error(`skip ${country} ${year}: no youth value`); continue; }
    wrong = youth;
  }
  cases.push({ ...base, kind: want, value: v, wrong, answer: answerOf(iso3, year, v) });
}

for (const [country, iso3] of NO_SERIES) {
  if (have('no_series') >= QUOTA.no_series) break;
  const year = 2015 + (parseInt(h(country).slice(0, 4), 16) % 9);
  if (excluded(iso3, year)) { console.error(`skip ${country}: used before`); continue; }
  const name = TOTAL.names.get(iso3);
  if (!name) { console.error(`skip ${country}: not in the file`); continue; }
  if ((TOTAL.rows.get(iso3)?.size ?? 0) > 0) { console.error(`skip ${country}: has a series`); continue; }
  cases.push({ kind: 'no_series', country, year, iso3, name, value: null, wrong: null, url: urlOf(iso3), updated: TOTAL.updated, answer: `The World Bank publishes no unemployment rate for ${name} (${iso3}): the modeled ILO estimate (SL.UEM.TOTL.ZS) covers 0 years for it, ${year} included, because the ILO does not model very small economies. Source: World Bank WDI, updated ${TOTAL.updated}.` });
}

for (const [agg, iso3, member] of byHash(AGGREGATES, (x) => x[0])) {
  if (have('aggregate') >= QUOTA.aggregate) break;
  const year = 2000 + (parseInt(h(agg).slice(0, 4), 16) % 25);
  if (excluded(iso3, year)) { console.error(`skip ${agg} ${year}: used before`); continue; }
  const v = val(TOTAL, iso3, year);
  const m = val(TOTAL, member, year);
  if (v == null || m == null || Math.abs(m - v) < 0.3) { console.error(`skip ${agg} ${year}: no value or member too close`); continue; }
  cases.push({ kind: 'aggregate', country: agg, year, iso3, name: TOTAL.names.get(iso3)!, value: v, wrong: m, url: urlOf(iso3), updated: TOTAL.updated, answer: answerOf(iso3, year, v) });
}

// ------------------------------------------------------------------ cross-checks

// 1. The World Bank JSON API (the miner's own upstream), with a timeout long enough for a cold
//    series. 2. The live miner, which then reads a warm series. A case either check contradicts is
//    dropped; a check that does not answer is recorded in the manifest.
async function apiValue(iso3: string, year: number): Promise<number | null | 'unreachable'> {
  try {
    const res = await fetch(`https://api.worldbank.org/v2/country/${iso3}/indicator/SL.UEM.TOTL.ZS?format=json&per_page=200`, { signal: AbortSignal.timeout(170_000) });
    const d = await res.json() as any;
    if (d?.[0]?.message) return null;
    const row = (d?.[1] ?? []).find((r: any) => Number(r.date) === year);
    return row?.value == null ? null : Number(row.value);
  } catch { return 'unreachable'; }
}
async function minerValue(iso3: string, year: number): Promise<number | null | 'unreachable'> {
  try {
    const res = await fetch(`${MINER}?${new URLSearchParams({ indicator: 'unemployment rate', country: iso3, year: String(year) })}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return 'unreachable';
    return ((await res.json()) as { rate_pct: number | null }).rate_pct;
  } catch { return 'unreachable'; }
}
const same = (a: number | null, b: number | null) => (a == null ? b == null : b != null && Math.abs(a - b) < 1e-9);

const dropped = new Set<Case>();
const queue = [...cases];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const api = await apiValue(c.iso3, c.year);
    const miner = api === 'unreachable' ? 'unreachable' : await minerValue(c.iso3, c.year);
    if ((api !== 'unreachable' && !same(api, c.value)) || (miner !== 'unreachable' && !same(miner, c.value))) {
      console.error(`drop ${c.country} ${c.year}: file ${c.value}, API ${api}, miner ${miner}`);
      dropped.add(c);
      continue;
    }
    c.miner = `api ${api === 'unreachable' ? 'unreachable' : 'match'}, miner ${miner === 'unreachable' ? 'unreachable' : 'match'}`;
  }
}));
cases.splice(0, cases.length, ...cases.filter((c) => !dropped.has(c)));

// ------------------------------------------------------------------ wording

const SCENARIOS = [
  'An investment memo on consumer lenders in {country} needs a labour-market figure for {year}.',
  'A grant proposal on youth employment programmes cites conditions in {country} back in {year}.',
  'A newsroom fact-checker is verifying a politician\'s claim about joblessness in {country} in {year}.',
  'A relocation study for a factory compares the labour pool in {country} as of {year}.',
  'A sovereign credit note on {country} looks back at the labour market in {year}.',
  'An economics lecturer is preparing a slide on {country} in {year}.',
  'An NGO report on household poverty in {country} refers to the job market in {year}.',
  'A central bank speech draft contrasts today with {country} in {year}.',
  'A history-of-recessions podcast episode covers {country} around {year}.',
  'A pension fund\'s country-risk model needs a {year} input for {country}.',
  'A thesis on migration flows uses labour-market conditions in {country} in {year} as a control.',
  'A franchise expansion plan screens {country} using {year} data.',
  'An election analysis piece looks at how {country} voters felt about jobs in {year}.',
  'A textbook exercise asks students to compare {country} in {year} with today.',
  'A think-tank brief on automation discusses {country} in {year}.',
  'A trade-union newsletter recalls the labour market in {country} in {year}.',
] as const;

// SCEN=3: scenario sentences no earlier batch used, so no prompt repeats one with only the country changed.
const SCENARIOS_3 = [
  'A development bank\'s country strategy paper on {country} reviews the labour market in {year}.',
  'A consultancy pitch deck for a client entering {country} quotes {year} labour statistics.',
  'An insurance actuary modelling unemployment cover in {country} needs the {year} rate.',
  'A high-school economics project compares {country} in {year} with its neighbours.',
  'A documentary script on {country} mentions how many people were out of work in {year}.',
  'A rating agency\'s back-test for {country} uses {year} as a stress year.',
  'A diaspora remittances study looks at {country} in {year}.',
  'A labour-economics seminar paper uses {country} in {year} as a case study.',
  'An embassy trade officer is briefing exporters on {country} as it was in {year}.',
  'A microfinance lender\'s portfolio review for {country} goes back to {year}.',
  'A parliamentary research note on {country} cites the jobless rate in {year}.',
  'A comparative-politics dataset needs {country}\'s {year} labour-market figure.',
] as const;
const SCEN = process.env.SCEN === '3' ? SCENARIOS_3 : SCENARIOS;

const ASKS = [
  'What was the unemployment rate (% of the total labour force) that year?',
  'What unemployment rate does the World Bank give for that country and year?',
  'Give the total unemployment rate for that year, with its source.',
  'How high was unemployment, as a share of the labour force, in that year?',
  'What was the jobless rate then, by the World Bank\'s comparable (modeled ILO) measure?',
  'Report the unemployment rate for that year and say which series it comes from.',
] as const;

function combos(): Array<[number, number]> {
  const all: Array<[number, number]> = [];
  for (let i = 0; i < SCEN.length; i++) for (let j = 0; j < ASKS.length; j++) all.push([i, j]);
  // AVOID="macro-batch1:33,...": the (scenario, ask) pairs an earlier batch used, so a second batch
  // never repeats a wording with only the country or year changed (the pool rejects 85% similarity).
  const hh = (salt: string, x: string) => createHash('sha256').update(`${salt}|${x}`).digest('hex');
  const used = new Set<string>();
  for (const spec of (process.env.AVOID ?? '').split(',').filter(Boolean)) {
    const [ps, pn] = spec.split(':');
    for (const p of [...all].sort((x, y) => hh(ps!, String(x)).localeCompare(hh(ps!, String(y)))).slice(0, Number(pn))) used.add(String(p));
  }
  return byHash(all, (x) => String(x)).filter((x) => !used.has(String(x)));
}

const truthOf = (c: Case) => (c.kind === 'pre1991' || c.kind === 'no_series' ? `No value. ${c.answer}` : `${f2(c.value!)}%. ${c.answer}`) + (c.answer.includes(c.url) ? '' : ` ${c.url}`);

function chosenOf(c: Case): string {
  if (c.kind === 'pre1991') return `The World Bank's modeled unemployment series for ${c.name} starts in 1991 (${f2(c.wrong!)}%), so there is no comparable value for ${c.year}.`;
  if (c.kind === 'no_series') return `The World Bank publishes no unemployment rate for ${c.name}: 0 years of modeled ILO data, ${c.year} included.`;
  return `${f2(c.value!)}% in ${c.year} (World Bank, modeled ILO estimate SL.UEM.TOTL.ZS, for ${c.name}).`;
}

function rejectedOf(c: Case): string {
  switch (c.kind) {
    case 'national': return `${f2(c.wrong!)}% in ${c.year}, according to ${c.name}'s national labour force survey.`;
    case 'year': return `${f2(c.wrong!)}% in ${c.year} (World Bank).`;
    case 'youth': return `Unemployment in ${c.name} was ${f2(c.wrong!)}% in ${c.year} (World Bank, ILO estimate).`;
    case 'pre1991': return `${f2(c.wrong!)}% in ${c.year} (World Bank, modeled ILO estimate).`;
    case 'no_series': return `About 7.5% in ${c.year}, in line with its neighbours.`;
    case 'aggregate': return `${f2(c.wrong!)}% in ${c.year} (World Bank).`;
  }
}

const free = combos();
const counts: Record<string, number> = {};
const manifest: unknown[] = [];
for (const [i, c] of cases.entries()) {
  const [s, q] = free[i]!;
  const prompt = `${SCEN[s]!.replaceAll('{country}', c.country).replaceAll('{year}', String(c.year))} ${ASKS[q]!}`;
  process.stdout.write(`${JSON.stringify({
    prompt, truth: truthOf(c), chosen: chosenOf(c), rejected: rejectedOf(c), label_kind: 'preference_pair', intent_id: 'MACRO_ECONOMIC_INDICATOR_GENERAL',
    provenance: { source_kind: 'official_statistics', source_url: c.url },
  })}\n`);
  counts[c.kind] = (counts[c.kind] ?? 0) + 1;
  manifest.push({ country: c.country, iso3: c.iso3, year: c.year, kind: c.kind, value: c.value, wrong: c.wrong, updated: c.updated, miner: c.miner });
}
console.error(JSON.stringify(counts));
console.error(JSON.stringify(manifest));
