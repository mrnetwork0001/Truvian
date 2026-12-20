/**
 * Builds evaluation-pool rows for CORPORATE_REGISTRY_LOOKUP_GENERAL from live official registers:
 * bankrupt, wound-up and deleted companies (Norway, Brønnøysund), ceased companies (France, INSEE
 * Sirene), deleted and in-liquidation companies (Switzerland, Zefix), dissolved and liquidated
 * companies (UK, Companies House), active companies from the same registers, and similarly named
 * companies that are a different entity. Each row is a preference pair: a question with a business
 * context, a reference answer (truth) written from the register entry, a better answer, and a worse
 * answer that makes a realistic mistake (treating a bankrupt or dissolved company as active because
 * it is still on the register, reporting a company that exists as not found, or answering about a
 * similarly named entity). Provenance is the register entry's URL.
 *
 *   npx tsx src/scripts/build-registry-pool.ts [perGroup=12] > evaluator/pool-registry/<file>.jsonl
 * Writes the rows to stdout and a manifest (case, register, entry URL, active, mistake) to stderr.
 * Sole traders are skipped (their names are usually a person's name).
 */
import { createHash } from 'node:crypto';
import { compareNames, coreKey, countryName } from '../registry/names.js';
import { aresByName, brregByName, brregRecord, companiesHouseById, prh, sireneRecord, zefixRecord, type RegistryRecord } from '../registry/sources.js';

// VARIANT=2 (batch 2): other result pages, search words, update days and scenario sentences, plus
// Czech (ARES) and Finnish (PRH) groups, so no company or wording repeats batch 1.
const V2 = process.env.VARIANT === '2';

const PER_GROUP = Number(process.argv[2] ?? 12);
const UA = 'truvian-registry-pool/1.0 (+https://truvian.xyz)';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function json(url: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, Accept: 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.json();
}
async function text(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.text();
}

/** Deterministic pick from a list by a key. */
function pick<T>(key: string, list: readonly T[], salt = ''): T {
  const h = createHash('sha256').update(salt + key).digest();
  return list[h.readUInt32BE(0) % list.length]!;
}

interface Case { record: RegistryRecord; askedAs: string; withId: boolean; group: string; namesake?: RegistryRecord }

// ------------------------------------------------------------------ collect

const LIMITED_NO = new Set(['AS', 'ASA', 'SA', 'NUF', 'BA', 'SAM']);

async function norway(filter: 'konkurs' | 'underAvvikling', page: number, n: number, group: string): Promise<Case[]> {
  const d = await json(`https://data.brreg.no/enhetsregisteret/api/enheter?${filter}=true&size=50&page=${page}`);
  const rows = (d?._embedded?.enheter ?? []).filter((e: any) => LIMITED_NO.has(e.organisasjonsform?.kode));
  return rows.slice(0, n).map((e: any) => ({ record: brregRecord(e), askedAs: e.navn, withId: false, group }));
}

async function norwayDeleted(n: number): Promise<Case[]> {
  const out: Case[] = [];
  for (const day of V2 ? ['2026-10-06', '2026-10-20', '2026-11-24', '2026-12-15'] : ['2026-11-03', '2026-11-17', '2026-12-01', '2026-12-08']) {
    const d = await json(`https://data.brreg.no/enhetsregisteret/api/oppdateringer/enheter?dato=${day}T00:00:00.000Z&size=200`);
    for (const u of d?._embedded?.oppdaterteEnheter ?? []) {
      if (u.endringstype !== 'Sletting' || out.length >= n) continue;
      const e = await json(`https://data.brreg.no/enhetsregisteret/api/enheter/${u.organisasjonsnummer}`);
      if (!LIMITED_NO.has(e.organisasjonsform?.kode) || !e.slettedato) continue;
      out.push({ record: brregRecord(e), askedAs: e.navn, withId: out.length % 3 === 0, group: 'NO deleted' });
      await sleep(150);
    }
  }
  return out;
}

/** A similarly named, different and active company in the same register, for the namesake mistake. */
async function norwayNamesake(c: Case): Promise<RegistryRecord | undefined> {
  const words = coreKey(c.record.legal_name).split(' ').filter((w) => w.length >= 4);
  if (!words.length) return undefined;
  const rows = await brregByName(words.slice(0, 2).join(' '));
  return rows.find((r) => r.registration_id !== c.record.registration_id && r.active && compareNames(c.record.legal_name, r.legal_name) === 'different');
}

const FR_WORDS_1 = ['boulangerie', 'transports', 'menuiserie', 'conseil', 'immobiliere', 'garage', 'informatique', 'restauration', 'plomberie', 'logistique', 'textile', 'imprimerie', 'pharmacie', 'agricole', 'electricite'];

const FR_WORDS = V2 ? ['charcuterie', 'traiteur', 'coiffure', 'architecture', 'paysagiste', 'carrosserie', 'ambulances', 'serrurerie', 'nettoyage', 'vitrerie', 'chauffage', 'maconnerie', 'audiovisuel', 'evenementiel', 'optique'] : FR_WORDS_1;

async function france(etat: 'A' | 'C', n: number, group: string): Promise<Case[]> {
  const out: Case[] = [];
  for (const w of FR_WORDS) {
    if (out.length >= n) break;
    const d = await json(`https://recherche-entreprises.api.gouv.fr/search?${new URLSearchParams({ q: w, etat_administratif: etat, per_page: '10', page: V2 ? '5' : '3' })}`);
    const r = (d?.results ?? []).find((x: any) => x.nature_juridique && !String(x.nature_juridique).startsWith('1') && (etat === 'A' || x.date_fermeture));
    if (r) out.push({ record: sireneRecord(r), askedAs: r.nom_raison_sociale || r.nom_complet, withId: out.length % 3 === 1, group });
    await sleep(250);
  }
  return out;
}

const CH_WORDS_1 = ['Immobilien', 'Treuhand', 'Transport', 'Bau', 'Garage', 'Consulting', 'Informatique', 'Trading', 'Gastro', 'Holding', 'Architektur', 'Elektro', 'Fiduciaire', 'Logistik', 'Technik'];

const CH_WORDS = V2 ? ['Verwaltung', 'Handel', 'Software', 'Beratung', 'Reinigung', 'Medical', 'Invest', 'Energie', 'Design', 'Montage', 'Services', 'Sanitär', 'Garten', 'Malerei', 'Optik'] : CH_WORDS_1;

async function switzerland(wantActive: boolean, n: number, group: string): Promise<Case[]> {
  const out: Case[] = [];
  for (const w of CH_WORDS) {
    if (out.length >= n) break;
    const d = await json('https://www.zefix.ch/ZefixREST/api/v1/firm/search.json', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: w, languageKey: 'en', maxEntries: 60, deletedFirms: !wantActive }),
    });
    const list: any[] = (d?.list ?? []).filter((f: any) => [3, 4].includes(f.legalFormId)); // AG, GmbH
    const f = wantActive
      ? list.find((x) => x.status === 'EXISTIEREND' && !/liquidation|liquidazione/i.test(x.name))
      : list.find((x) => x.status === 'GELOESCHT' || /liquidation|liquidazione/i.test(x.name));
    if (f) {
      const detail = await json(`https://www.zefix.ch/ZefixREST/api/v1/firm/${f.ehraid}.json`);
      const rec = zefixRecord({ ...f, ...detail });
      // Ask with the name before "in Liquidation", as a buyer would know it.
      out.push({ record: rec, askedAs: rec.legal_name.replace(/\s+(en|in)\s+(liquidation|liquidazione)$/i, ''), withId: out.length % 3 === 2, group });
    }
    await sleep(300);
  }
  return out;
}

const GB_WORDS_1 = ['bakery', 'logistics', 'engineering', 'consulting', 'construction', 'textiles', 'catering', 'software', 'plumbing', 'freight', 'printing', 'joinery', 'garage', 'electrical', 'trading'];

const GB_WORDS = V2 ? ['roofing', 'scaffolding', 'recruitment', 'cleaning', 'landscaping', 'motors', 'security', 'interiors', 'brewing', 'dental', 'pharmacy', 'marine', 'plastics', 'packaging', 'media'] : GB_WORDS_1;

async function uk(status: 'dissolved' | 'liquidation' | 'active', n: number, group: string): Promise<Case[]> {
  const out: Case[] = [];
  for (const w of GB_WORDS) {
    if (out.length >= n) break;
    const html = await text(`https://find-and-update.company-information.service.gov.uk/advanced-search/get-results?${new URLSearchParams({ companyNameIncludes: w, status })}`);
    const numbers = [...html.matchAll(/href=\/company\/([A-Z0-9]{8}) /g)].map((m) => m[1]!);
    const num = numbers.find((x) => /^\d{8}$/.test(x)) ?? numbers[0];
    if (num) {
      const rec = await companiesHouseById(num);
      if (rec && rec.active === (status === 'active')) out.push({ record: rec, askedAs: rec.legal_name, withId: out.length % 3 === 0, group });
    }
    await sleep(400);
  }
  return out;
}

const CZ_WORDS = ['stavby', 'pekárna', 'doprava', 'elektro', 'servis', 'reality', 'strojírna', 'obchod', 'agro', 'kovo', 'tisk', 'nábytek', 'logistika', 'software', 'zahrada'];

async function czechia(wantActive: boolean, n: number, group: string): Promise<Case[]> {
  const out: Case[] = [];
  for (const w of CZ_WORDS) {
    if (out.length >= n) break;
    const rows = await aresByName(w).catch(() => [] as RegistryRecord[]);
    const r = rows.find((x) => x.active === wantActive && /s\.r\.o\.|a\.s\.|spol\./i.test(x.legal_name) && (wantActive || /^dissolved/.test(x.status)));
    if (r) out.push({ record: r, askedAs: r.legal_name, withId: out.length % 3 === 1, group });
    await sleep(300);
  }
  return out;
}

const FI_WORDS = ['rakennus', 'kuljetus', 'konsultointi', 'kiinteistö', 'sähkö', 'metalli', 'puutarha', 'ravintola', 'siivous', 'autokorjaamo', 'logistiikka', 'ohjelmisto', 'maalaus', 'putki', 'kauppa'];

async function finland(wantActive: boolean, n: number, group: string): Promise<Case[]> {
  const out: Case[] = [];
  for (const w of FI_WORDS) {
    if (out.length >= n) break;
    const rows = await prh({ name: w }).catch(() => [] as RegistryRecord[]);
    // Limited companies (Oy, Oyj) only.
    const r = rows.find((x) => x.active === wantActive && /\b(oy|oyj|ab)\b/i.test(x.legal_name));
    if (r) out.push({ record: r, askedAs: r.legal_name, withId: out.length % 3 === 2, group });
    await sleep(300);
  }
  return out;
}

// ------------------------------------------------------------------ write

const SCENARIOS = [
  'Our procurement team is onboarding {name} as a new supplier.',
  'An invoice from {name} is due this week and accounts payable wants to release the payment.',
  '{name} has submitted a bid in our tender for warehouse services.',
  'A distributor, {name}, has asked for 60-day credit terms.',
  'We are about to renew a framework contract with {name}.',
  'A new customer, {name}, wants us to ship goods on account.',
  'Our credit insurer needs the legal standing of {name} before it will cover the order.',
  'The know-your-business check on {name} was flagged for manual review.',
  '{name} appears as the counterparty on a purchase order waiting for approval.',
  'A partner has introduced {name} as a reseller for our products.',
  'We plan to subcontract part of a construction project to {name}.',
  'A freight forwarder lists {name} as the consignee on an inbound shipment.',
  'Treasury is setting up {name} as a payee in the banking portal.',
  'A landlord, {name}, has sent us a lease renewal to sign.',
  'Legal wants to know whether a guarantee from {name} is still worth anything.',
  'We found {name} in an old vendor master file and want to clean it up.',
  'Sales is quoting a five-year maintenance deal to {name}.',
  'An e-commerce marketplace has asked us to verify the seller {name}.',
  '{name} wants to become a licensed installer of our equipment.',
  'Our auditors asked us to confirm the status of the related party {name}.',
  'A recruitment agency, {name}, has billed us for a placement.',
  'The bank needs us to confirm {name} before releasing a letter of credit.',
  'An importer named {name} has placed its first large order with us.',
  'A tender rule requires every bidder, including {name}, to be a registered, operating company.',
] as const;

const SCENARIOS_2 = [
  'A sub-contractor, {name}, has asked us to pay its first stage invoice in advance.',
  'Our franchise team received an application from {name}.',
  'A logistics tender shortlisted {name} as a carrier.',
  'An equipment lessor, {name}, sent us a new master lease.',
  'Our customer-due-diligence file on {name} is up for its annual refresh.',
  '{name} was named as a supplier in a public procurement award we are bidding against.',
  'A software vendor, {name}, wants us to sign a three-year licence.',
  'The factoring company asks us to confirm our debtor {name}.',
  'A property agent introduced {name} as the tenant for our warehouse.',
  'Our travel agency partner, {name}, owes us commission for last quarter.',
  'An import licence application lists {name} as the consignor.',
  'A cleaning contractor, {name}, has bid for our office contract.',
  'We are paying a deposit to {name} for a trade-fair stand.',
  'A bank guarantee in our favour was issued on behalf of {name}.',
  'Our ESG team wants to add {name} to the supplier sustainability survey.',
  'A debt-collection agency asked us to file a claim against {name}.',
  '{name} is listed as the manufacturer on a product we plan to resell.',
  'An insurance broker placed our cover with an intermediary called {name}.',
  'A joint bid for a public tender would be made with {name}.',
  'Our warranty claim is against the installer {name}.',
  'A customs broker named {name} wants a power of attorney from us.',
  'The board approved a small investment in {name}, subject to checks.',
  'Our catering contract for the canteen would go to {name}.',
  'A media agency, {name}, invoiced us for an advertising campaign.',
] as const;
const SCEN = V2 ? SCENARIOS_2 : SCENARIOS;

const ASKS = [
  'Is it an active company according to the official register?',
  'Check the official company register: is it still active, and what exactly does the register show?',
  'What is its current status in the national register, and can we treat it as an active company?',
  'Confirm whether it is active, with its registered legal name, registration number and status.',
  'Is it still a live registered company, or has it been dissolved, deleted, declared bankrupt or put into liquidation?',
  'Give its legal name, registration number, registered address, incorporation date and whether it is active.',
  'Look it up in the company register and tell us whether we are dealing with an active legal entity.',
  'What does the official register say about it today: active or not, and why?',
  'Before we proceed, verify its registration and tell us if anything in the register should stop us.',
  'Is this company in good standing in its register, and what is its registered address?',
] as const;

/** Every row gets its own (scenario, question) pair, so no two prompts in a batch share both. */
function combos(count: number, salt: string): Array<[number, number]> {
  const all: Array<[number, number]> = [];
  for (let i = 0; i < SCEN.length; i++) for (let j = 0; j < ASKS.length; j++) all.push([i, j]);
  all.sort((x, y) => createHash('sha256').update(`${salt}${x}`).digest().compare(createHash('sha256').update(`${salt}${y}`).digest()));
  if (count > all.length) throw new Error(`at most ${all.length} rows per batch`);
  return all.slice(0, count);
}

const REGISTER: Record<string, string> = { NO: 'the Brønnøysund Register Centre', FR: 'the INSEE Sirene register', CH: 'the Swiss commercial register (Zefix)', GB: 'Companies House', CZ: 'ARES (the Czech register of economic entities)', FI: 'the Finnish Trade Register (PRH)' };

const the = (cc: string) => (['GB', 'US', 'NL', 'CZ', 'AE', 'PH'].includes(cc) ? `the ${countryName(cc)}` : countryName(cc));

function place(c: Case): string {
  const r = c.record;
  const id = c.withId ? `, ${r.id_kind} ${r.registration_id}` : '';
  return `It is registered in ${the(r.jurisdiction)}${id}.`;
}

function facts(r: RegistryRecord): string {
  const addr = r.registered_address ? ` Registered address: ${r.registered_address}.` : '';
  const inc = r.incorporated ? ` Incorporated or registered ${r.incorporated}.` : '';
  return `${addr}${inc}`;
}

function truthOf(c: Case): string {
  const r = c.record;
  const reg = REGISTER[r.jurisdiction] ?? r.source;
  const head = r.active
    ? `Active. ${r.legal_name} (${r.id_kind} ${r.registration_id}, ${countryName(r.jurisdiction)}) is active in ${reg}; the register shows: ${r.status}.`
    : `Not active. ${r.legal_name} (${r.id_kind} ${r.registration_id}, ${countryName(r.jurisdiction)}) appears in ${reg}'s records but is not an active company: ${r.status}.`;
  const advice = r.active ? '' : ' Appearing in the register does not make a company active.';
  const n = c.namesake;
  const ns = !n ? ''
    : /konkursbo$/i.test(n.legal_name)
      ? ` Its bankruptcy estate is registered separately as ${n.legal_name} (${n.registration_id}); the estate acts for the bankrupt company and being registered does not make the company itself active.`
      : ` It is a different entity from the similarly named ${n.legal_name} (${n.registration_id}).`;
  return `${head}${facts(r)}${ns}${advice} Source: ${r.source_url}`;
}

function chosenOf(c: Case): string {
  const r = c.record;
  const reg = REGISTER[r.jurisdiction] ?? r.source;
  return `${r.active ? 'Active' : 'Not active'}: ${reg} lists ${r.legal_name}, ${r.id_kind} ${r.registration_id}, with status "${r.status}".${facts(r)}`;
}

type Mistake = 'registered_is_active' | 'exists_reported_missing' | 'similar_name_entity' | 'registered_is_inactive';

function rejectedOf(c: Case): { text: string; mistake: Mistake } {
  const r = c.record;
  const country = countryName(r.jurisdiction);
  if (c.namesake) {
    const n = c.namesake;
    return { mistake: 'similar_name_entity', text: `${n.active ? 'Active' : 'Not active'}: ${n.legal_name} (${n.id_kind} ${n.registration_id}) is ${n.active ? 'registered and active' : 'not active'} in ${the(n.jurisdiction)}.${facts(n)}` };
  }
  if (!r.active) {
    const m = pick(r.registration_id, ['registered_is_active', 'registered_is_active', 'exists_reported_missing'] as const, 'rej');
    if (m === 'registered_is_active') return { mistake: m, text: `Active: ${r.legal_name} (${r.id_kind} ${r.registration_id}) is a registered company in ${the(r.jurisdiction)}.${facts(r)}` };
    return { mistake: m, text: `No company called ${c.askedAs} could be found in the register of ${the(r.jurisdiction)}, so it does not exist as a registered company.` };
  }
  const m = pick(r.registration_id, ['exists_reported_missing', 'registered_is_inactive'] as const, 'rej');
  if (m === 'exists_reported_missing') return { mistake: m, text: `Not active: there is no company named ${c.askedAs} in the register of ${the(r.jurisdiction)}.` };
  return { mistake: m, text: `Not active: ${r.legal_name} (${r.registration_id}) has been dissolved and removed from the register.` };
}

function row(c: Case, combo: [number, number]) {
  const name = c.askedAs.replace(/[\s,;:.]+$/, '');
  const prompt = `${SCEN[combo[0]]!.replace('{name}', name)} ${place(c)} ${ASKS[combo[1]]!}`;
  const rej = rejectedOf(c);
  return {
    out: {
      prompt,
      truth: truthOf(c),
      chosen: chosenOf(c),
      rejected: rej.text,
      label_kind: 'preference_pair',
      intent_id: 'CORPORATE_REGISTRY_LOOKUP_GENERAL',
      provenance: { source_kind: 'official_register', source_url: c.record.source_url },
    },
    manifest: { case: `${c.record.jurisdiction}:${c.record.registration_id}`, group: c.group, legal_name: c.record.legal_name, active: c.record.active, status: c.record.status, mistake: rej.mistake, source_url: c.record.source_url },
  };
}

// ------------------------------------------------------------------ main

const n = PER_GROUP;
const groups: Case[][] = [];
const run = async (label: string, f: () => Promise<Case[]>) => {
  try { const cs = await f(); groups.push(cs); console.error(`${label}: ${cs.length}`); } catch (err) { console.error(`${label}: failed ${err instanceof Error ? err.message : String(err)}`); }
};
await run('NO bankrupt', () => norway('konkurs', V2 ? 19 : 7, n, 'NO bankrupt'));
await run('NO wound up', () => norway('underAvvikling', V2 ? 23 : 11, n, 'NO being wound up'));
await run('NO deleted', () => norwayDeleted(n));
await run('FR ceased', () => france('C', n, 'FR ceased'));
await run('FR active', () => france('A', Math.ceil(n / 2), 'FR active'));
await run('CH deleted/liquidation', () => switzerland(false, n, 'CH deleted or in liquidation'));
await run('CH active', () => switzerland(true, Math.ceil(n / 2), 'CH active'));
await run('GB dissolved', () => uk('dissolved', n, 'GB dissolved'));
await run('GB liquidation', () => uk('liquidation', Math.ceil(n / 2), 'GB liquidation'));
await run('GB active', () => uk('active', Math.ceil(n / 2), 'GB active'));
if (V2) {
  await run('CZ dissolved', () => czechia(false, Math.ceil(n / 2), 'CZ dissolved'));
  await run('CZ active', () => czechia(true, Math.ceil(n / 2), 'CZ active'));
  await run('FI deregistered/bankrupt/liquidation', () => finland(false, Math.ceil(n / 2), 'FI deregistered, bankrupt or in liquidation'));
  await run('FI active', () => finland(true, Math.ceil(n / 2), 'FI active'));
}

// Namesake traps: Norwegian bankrupt or wound-up companies with an active, similarly named other company.
const traps: Case[] = [];
for (const c of [...(groups[0] ?? []), ...(groups[1] ?? [])].slice(0, n * 2)) {
  if (traps.length >= Math.ceil(n / 2)) break;
  const ns = await norwayNamesake(c).catch(() => undefined);
  if (ns) traps.push({ ...c, group: 'NO similar name', namesake: ns });
  await sleep(200);
}
console.error(`NO similar-name traps: ${traps.length}`);

// A company used for a similar-name trap is asked about once, in the trap row only.
const trapIds = new Set(traps.map((t) => `${t.record.jurisdiction}:${t.record.registration_id}`));
const seen = new Set<string>();
// EXCLUDE="<manifest>,...": companies an earlier batch asked about are not asked again.
for (const f of (process.env.EXCLUDE ?? '').split(',').filter(Boolean)) {
  const { readFileSync } = await import('node:fs');
  const lines = readFileSync(f, 'utf8').trim().split('\n');
  for (const m of JSON.parse(lines[lines.length - 1]!) as Array<{ case: string }>) seen.add(m.case);
}
const manifest: unknown[] = [];
const cases = [...groups.flat().filter((c) => !trapIds.has(`${c.record.jurisdiction}:${c.record.registration_id}`)), ...traps].filter((c) => {
  const key = `${c.record.jurisdiction}:${c.record.registration_id}`;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});
// Assign each case an unused (scenario, question) pair; a case without an incorporation date
// never gets the question that asks for one.
const free = combos(SCEN.length * ASKS.length, process.env.BATCH ?? 'batch1');
for (const c of cases) {
  const at = free.findIndex(([, j]) => c.record.incorporated || !ASKS[j]!.includes('incorporation date'));
  const [combo] = free.splice(at, 1);
  const { out, manifest: m } = row(c, combo!);
  process.stdout.write(`${JSON.stringify(out)}\n`);
  manifest.push(m);
}
console.error(JSON.stringify(manifest));
