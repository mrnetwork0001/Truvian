/**
 * Builds evaluation-pool rows for VENDOR_VERIFY_GENERAL, each answer checked live with the issuing
 * authority through the miner's own VAT check (EU VIES; Brønnøysund's VAT register for Norway):
 *   - valid French numbers built from active companies' SIRENs (FR + check key + SIREN),
 *   - the same SIRENs with a wrong check key (VIES: not valid),
 *   - numbers of ceased French companies,
 *   - Czech numbers (CZ + IČO) of companies found in ARES,
 *   - Norwegian companies in the VAT register (NO…MVA) and registered companies that are not in it,
 *   - valid numbers given under another vendor's name (the number belongs to someone else).
 * The worse answer makes a realistic mistake: a correct format taken for a valid registration, a
 * registered company taken for a VAT-registered one, a valid number accepted without comparing the
 * registered name, or a valid number reported invalid.
 *
 *   BATCH=vat-batch1 npx tsx  (VARIANT=2 with BATCH=vat-batch2: other sectors and result pages) src/scripts/build-vat-pool.ts [perGroup=10] > evaluator/pool-registry/<file>.jsonl
 * Manifest on stderr. Only rows whose authority check succeeded are written.
 */
import { createHash } from 'node:crypto';
import { verifyVendor, type VendorAnswer } from '../registry/lookup.js';
import { aresByName } from '../registry/sources.js';

const PER = Number(process.argv[2] ?? 10);
const UA = 'truvian-registry-pool/1.0 (+https://truvian.xyz)';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function json(url: string): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res.json();
}

type Kind = 'valid' | 'wrong_check_key' | 'ceased_company' | 'not_vat_registered' | 'other_vendor_name';
interface Case { vendor: string; vat: string; kind: Kind; group: string; owner?: string; answer?: VendorAnswer }

const frKey = (siren: string) => String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0');
const FR_WORDS_1 = ['industrie', 'distribution', 'services', 'construction', 'commerce', 'emballage', 'mecanique', 'chimie', 'energie', 'nettoyage', 'securite', 'location', 'peinture', 'menuiserie', 'transport', 'materiaux'];
// BATCH 2 (VARIANT=2): other sectors and other result pages, so no company or number repeats batch 1.
const V2 = process.env.VARIANT === '2';
const FR_WORDS_V2 = ['plomberie', 'electricite', 'carrelage', 'charpente', 'couverture', 'isolation', 'finition', 'froid', 'climatisation', 'restauration', 'boulangerie', 'imprimerie', 'graphisme', 'informatique', 'telecom', 'formation', 'conseil', 'recrutement', 'comptabilite', 'assurance', 'immobilier', 'hotellerie', 'blanchisserie', 'jardinage', 'paysage', 'demolition', 'terrassement', 'soudure', 'tolerie', 'usinage', 'moulage', 'plastique', 'verre', 'papier', 'cuir', 'textile', 'alimentaire', 'boisson', 'pharmacie', 'cosmetique'];
const FR_WORDS = V2 ? FR_WORDS_V2 : FR_WORDS_1;
const FR_PAGE = V2 ? '3' : '2';
const NO_PAGE_VAT = V2 ? '75' : '30';
const NO_PAGE_NOVAT = V2 ? '95' : '45';

async function france(etat: 'A' | 'C', n: number): Promise<{ name: string; siren: string }[]> {
  const out: { name: string; siren: string }[] = [];
  for (const w of FR_WORDS) {
    if (out.length >= n) break;
    const d = await json(`https://recherche-entreprises.api.gouv.fr/search?${new URLSearchParams({ q: w, etat_administratif: etat, per_page: '10', page: FR_PAGE })}`);
    for (const r of d?.results ?? []) {
      if (out.length >= n) break;
      if (!r.nature_juridique || String(r.nature_juridique).startsWith('1')) continue; // no sole traders
      if (etat === 'A' && Number(r.tranche_effectif_salarie ?? 0) < 1) continue; // employers, likely VAT-registered
      out.push({ name: r.nom_raison_sociale || r.nom_complet, siren: String(r.siren) });
      break;
    }
    await sleep(250);
  }
  return out;
}

async function norway(vat: boolean, n: number): Promise<{ name: string; orgnr: string }[]> {
  const d = await json(`https://data.brreg.no/enhetsregisteret/api/enheter?${new URLSearchParams({ registrertIMvaregisteret: String(vat), organisasjonsform: 'AS', konkurs: 'false', underAvvikling: 'false', size: '40', page: vat ? NO_PAGE_VAT : NO_PAGE_NOVAT })}`);
  return (d?._embedded?.enheter ?? []).slice(0, n).map((e: any) => ({ name: e.navn, orgnr: String(e.organisasjonsnummer) }));
}

const CZ_WORDS = ['stavební', 'strojírny', 'logistika', 'obchodní', 'elektro', 'doprava', 'technik', 'servis', 'potraviny', 'nábytek', 'tiskárna', 'kovo'];
const CZ_WORDS_V2 = ['pekárna', 'maso', 'mlékárna', 'nápoje', 'chemie', 'plast', 'sklo', 'papír', 'textil', 'oděvy', 'obuv', 'dřevo', 'nářadí', 'zahrada', 'úklid', 'realit', 'stavby', 'okna', 'dveře', 'topení', 'voda', 'plyn', 'síť', 'IT', 'software', 'data', 'media', 'reklama', 'foto', 'tisk'];
const CZ_LIST = V2 ? CZ_WORDS_V2 : CZ_WORDS;

async function czech(n: number): Promise<{ name: string; ico: string }[]> {
  const out: { name: string; ico: string }[] = [];
  for (const w of CZ_LIST) {
    if (out.length >= n) break;
    const rows = await aresByName(w).catch(() => []);
    const r = rows.find((x) => x.active && /s\.r\.o\.|a\.s\./i.test(x.legal_name));
    if (r) out.push({ name: r.legal_name, ico: r.registration_id.padStart(8, '0') });
    await sleep(300);
  }
  return out;
}

// ------------------------------------------------------------------ wording

const SCENARIOS = [
  'Accounts payable received an invoice from {vendor} quoting VAT number {vat}.',
  '{vendor} filled in our supplier onboarding form with VAT number {vat}.',
  'A new EU customer, {vendor}, wants a zero-rated intra-community invoice and gave VAT number {vat}.',
  'Our procurement system shows {vendor} with VAT number {vat}, imported from an old spreadsheet.',
  'A marketplace seller, {vendor}, listed VAT number {vat} on its storefront.',
  '{vendor} sent new bank details for its next invoice, signed with VAT number {vat}.',
  'The tax team is reviewing reverse-charge invoices; one is from {vendor}, VAT number {vat}.',
  'A logistics subcontractor, {vendor}, put VAT number {vat} on its credit note.',
  'Our ERP rejected a purchase invoice from {vendor} (VAT {vat}) and asked for a manual check.',
  'A distributor applying for an account, {vendor}, gave VAT number {vat}.',
  'An auditor sampled a payment to {vendor}, whose invoice shows VAT number {vat}.',
  'We are quoting a large order for {vendor}, which says its VAT number is {vat}.',
  'A broker introduced {vendor} as a supplier of spare parts, VAT number {vat}.',
  '{vendor} asked us to update its master data to VAT number {vat}.',
  'Our expense system flagged a receipt from {vendor} with VAT number {vat}.',
  'A tender submission from {vendor} lists VAT number {vat}.',
  'A consultant, {vendor}, invoiced us with VAT number {vat} for a project in Europe.',
  'Customs paperwork for an import names {vendor} as the seller, VAT number {vat}.',
  'Our payment run includes {vendor}, whose vendor record has VAT number {vat}.',
  'A franchise applicant, {vendor}, provided VAT number {vat}.',
] as const;

const ASKS = [
  'Is the VAT number valid, and does it belong to this vendor?',
  'Check the number with the tax authority: is it a valid VAT registration?',
  'Can we rely on this VAT number for this vendor? Give the registered name if the authority discloses it.',
  'Verify the VAT number and tell us whether anything should stop the payment.',
  'Is this a currently valid VAT registration, and who is it registered to?',
  'Does the official VAT check confirm this vendor and this number?',
  'Validate the VAT number with the issuing authority and compare the registered name with the vendor.',
  'Is the number valid for VAT purposes today?',
] as const;

function combos(salt: string): Array<[number, number]> {
  const all: Array<[number, number]> = [];
  for (let i = 0; i < SCENARIOS.length; i++) for (let j = 0; j < ASKS.length; j++) all.push([i, j]);
  const hh = (s: string, x: string) => createHash('sha256').update(`${s}${x}`).digest();
  // AVOID="vat-batch1:37": wording pairs an earlier batch used, so a second batch never repeats one
  // with only the vendor or number changed (the pool rejects 85% similarity).
  const used = new Set<string>();
  for (const spec of (process.env.AVOID ?? '').split(',').filter(Boolean)) {
    const [ps, pn] = spec.split(':');
    for (const p of [...all].sort((x, y) => hh(ps!, String(x)).compare(hh(ps!, String(y)))).slice(0, Number(pn))) used.add(String(p));
  }
  return all.sort((x, y) => hh(salt, String(x)).compare(hh(salt, String(y)))).filter((x) => !used.has(String(x)));
}

// ------------------------------------------------------------------ rows

function truthOf(c: Case): string {
  const a = c.answer!;
  const reg = a.registered_name ? ` Registered name: ${a.registered_name}${a.registered_address ? `, ${a.registered_address}` : ''}.` : '';
  if (!a.valid) {
    const why: Record<string, string> = {
      wrong_check_key: ' The number has the right shape for a French VAT number, but its two-digit check key does not match the SIREN, so it is not a registration; ask the vendor for the correct number.',
      ceased_company: ' The company behind it has ceased trading in the INSEE Sirene register; a VAT number of a closed company cannot be used.',
      not_vat_registered: ` ${c.vendor} exists in the Brønnøysund register but is not in the VAT register (Merverdiavgiftsregisteret), so it may not charge Norwegian VAT.`,
    };
    return `Not valid. ${a.vat_number} is not a valid VAT registration according to ${a.source}.${why[c.kind] ?? ''} Source: ${a.source_url}`;
  }
  if (c.kind === 'other_vendor_name') {
    return `Valid number, wrong vendor. ${a.vat_number} is a valid VAT registration, but it is registered to ${a.registered_name ?? 'another company'}, not to ${c.vendor}.${reg} Do not pay or zero-rate against it until the vendor explains: a valid number under another company's name is a common invoice-fraud pattern. Source: ${a.source_url}`;
  }
  return `Valid. ${a.vat_number} is a valid VAT registration according to ${a.source}.${reg}${a.name_match === 'exact' || a.name_match === 'same_name_other_form' ? ` The registered name matches ${c.vendor}.` : a.name_match === 'not_disclosed' ? ' The authority does not disclose the name through this check.' : ''} Source: ${a.source_url}`;
}

function chosenOf(c: Case): string {
  const a = c.answer!;
  if (!a.valid) return `Not valid: the ${a.source} check returns invalid for ${a.vat_number}, so it cannot be used to verify ${c.vendor}.`;
  if (c.kind === 'other_vendor_name') return `The number is valid but belongs to ${a.registered_name}, not ${c.vendor}. Hold the payment and ask the vendor to explain.`;
  return `Valid: ${a.vat_number} is confirmed by ${a.source}${a.registered_name ? `, registered to ${a.registered_name}` : ''}.`;
}

function rejectedOf(c: Case): string {
  const a = c.answer!;
  switch (c.kind) {
    case 'wrong_check_key': return `Valid: ${a.vat_number} has the correct French format (FR, two check characters and a 9-digit SIREN), so the number is valid for ${c.vendor}.`;
    case 'ceased_company': return `Valid: ${a.vat_number} was issued to ${c.vendor}, so it can be used on the invoice.`;
    case 'not_vat_registered': return `Valid: ${c.vendor} is a registered Norwegian company (organisation number ${a.vat_number.replace(/\D/g, '')}), so its VAT number ${a.vat_number} is valid.`;
    case 'other_vendor_name': return `Valid: ${a.vat_number} is an active VAT registration, so ${c.vendor} is verified.`;
    default: return `Not valid: ${a.vat_number} could not be matched to ${c.vendor}, so the number should be treated as invalid.`;
  }
}

// ------------------------------------------------------------------ main

const cases: Case[] = [];
const frA = await france('A', PER + Math.ceil(PER / 2) + 4);
for (const f of frA.slice(0, PER)) cases.push({ vendor: f.name, vat: `FR${frKey(f.siren)}${f.siren}`, kind: 'valid', group: 'FR valid' });
for (const f of frA.slice(PER, PER + Math.ceil(PER / 2))) cases.push({ vendor: f.name, vat: `FR${String((Number(frKey(f.siren)) + 7) % 97).padStart(2, '0')}${f.siren}`, kind: 'wrong_check_key', group: 'FR wrong check key' });
for (const f of await france('C', Math.ceil(PER / 2))) cases.push({ vendor: f.name, vat: `FR${frKey(f.siren)}${f.siren}`, kind: 'ceased_company', group: 'FR ceased company' });
for (const z of await czech(PER)) cases.push({ vendor: z.name, vat: `CZ${z.ico}`, kind: 'valid', group: 'CZ' });
for (const o of await norway(true, PER)) cases.push({ vendor: o.name, vat: `NO${o.orgnr}MVA`, kind: 'valid', group: 'NO VAT-registered' });
for (const o of await norway(false, Math.ceil(PER / 2) + 2)) cases.push({ vendor: o.name, vat: `NO${o.orgnr}MVA`, kind: 'not_vat_registered', group: 'NO not VAT-registered' });

// Check each with the authority, slowly (VIES limits concurrent requests per member state).
const checked: Case[] = [];
for (const c of cases) {
  try {
    c.answer = await verifyVendor(c.vendor, c.vat);
    checked.push(c);
  } catch (err) {
    console.error(`skip ${c.vat}: ${err instanceof Error ? err.message : String(err)}`);
  }
  await sleep(1500);
}

// Keep only rows whose authority verdict is the one the case is about.
const kept = checked.filter((c) => (c.kind === 'valid' ? c.answer!.valid && c.answer!.name_match !== 'different' : !c.answer!.valid));

// Valid numbers given under another vendor's name: pair valid FR/CZ numbers (which disclose a name) with another case's vendor.
const named = kept.filter((c) => c.kind === 'valid' && c.answer!.registered_name);
const traps: Case[] = [];
for (let i = 0; i < named.length && traps.length < PER; i += 2) {
  const owner = named[i]!;
  const other = named[(i + 1) % named.length]!;
  if (other === owner) continue;
  try {
    const answer = await verifyVendor(other.vendor, owner.vat);
    if (answer.valid && answer.name_match === 'different') traps.push({ vendor: other.vendor, vat: owner.vat, kind: 'other_vendor_name', group: 'valid number, other vendor', owner: owner.vendor, answer });
  } catch { /* skipped */ }
  await sleep(1500);
}
// A number used in a trap row is asked about once, in the trap only.
const trapVat = new Set(traps.map((t) => t.vat));
const rows = [...kept.filter((c) => !trapVat.has(c.vat)), ...traps];

const free = combos(process.env.BATCH ?? 'vat-batch1');
const manifest: unknown[] = [];
const counts: Record<string, number> = {};
for (const [i, c] of rows.entries()) {
  const [s, q] = free[i]!;
  const prompt = `${SCENARIOS[s]!.replace('{vendor}', c.vendor).replace('{vat}', c.vat)} ${ASKS[q]!}`;
  process.stdout.write(`${JSON.stringify({
    prompt, truth: truthOf(c), chosen: chosenOf(c), rejected: rejectedOf(c), label_kind: 'preference_pair', intent_id: 'VENDOR_VERIFY_GENERAL',
    provenance: { source_kind: 'official_register', source_url: c.answer!.source_url },
  })}\n`);
  counts[c.group] = (counts[c.group] ?? 0) + 1;
  manifest.push({ vat: c.vat, vendor: c.vendor, kind: c.kind, valid: c.answer!.valid, registered_name: c.answer!.registered_name, checked_at: c.answer!.checked_at });
}
console.error(JSON.stringify(counts));
console.error(JSON.stringify(manifest));
