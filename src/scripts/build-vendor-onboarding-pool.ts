/**
 * Builds evaluation-pool rows for VENDOR_VERIFY_GENERAL in the onboarding shapes the intent covers
 * besides a bare VAT check:
 *   - GLEIF registry verdict: "verify the vendor: registration verdict, LEI and jurisdiction".
 *     Real entities picked by hash from GLEIF (legal entities with a legal-form word in the name):
 *       issued:   entity ACTIVE, LEI ISSUED -> registered; the worse answer gives a similarly named
 *                 entity's LEI, or the wrong jurisdiction;
 *       lapsed:   entity ACTIVE, LEI LAPSED -> registered, but the LEI is not current; the worse
 *                 answer calls the LEI valid;
 *       inactive: entity INACTIVE, LEI RETIRED -> not an active legal entity; the worse answer
 *                 calls it registered because the LEI record exists.
 *   - Combined onboarding verdict (registry status plus VAT validity plus name):
 *       France: INSEE Sirene + EU VIES (approve; ceased company; wrong check key; number of another
 *               company);
 *       Norway: Brønnøysund + its VAT register (approve; registered but not VAT-registered;
 *               bankrupt).
 * Every truth is read from the raw upstream record (GLEIF API, recherche-entreprises / Sirene,
 * Brønnøysund API, VIES through the miner's own check) and then asked of the live registry miner
 * (truth.truvian.xyz/registry); a case where they disagree is dropped.
 *
 *   BATCH=vv-batch3 npx tsx src/scripts/build-vendor-onboarding-pool.ts > evaluator/pool-registry/vendor-verify-batch3.jsonl 2> manifest
 * EXCLUDE="<manifest>,...": VAT numbers an earlier batch used are not asked again.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { verifyVendor, type VendorAnswer } from '../registry/lookup.js';
import { compareNames, countryName } from '../registry/names.js';

const SALT = process.env.BATCH ?? 'vv-batch3';
const MINER = process.env.REGISTRY_MINER_URL ?? 'https://truth.truvian.xyz/registry';
const UA = 'truvian-registry-pool/1.0 (+https://truvian.xyz)';
const N_GLEIF = Number(process.env.N_GLEIF ?? 9); // per status
const N_COMBINED = Number(process.env.N_COMBINED ?? 4); // per French / Norwegian group
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const h = (s: string) => createHash('sha256').update(`${SALT}|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => (h(key(a)) < h(key(b)) ? -1 : 1));
const hn = (s: string, mod: number) => parseInt(h(s).slice(0, 8), 16) % mod;

async function getJson(url: string, tries = 3): Promise<{ status: number; body: any }> {
  let last = '';
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(60_000) });
      const text = await res.text();
      let body: any = null;
      try { body = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) return { status: res.status, body };
      last = `HTTP ${res.status}`;
    } catch (err) { last = err instanceof Error ? err.message : String(err); }
    await sleep(1500 * (i + 1));
  }
  throw new Error(`${url.slice(0, 100)}: ${last}`);
}
const miner = (path: string, q: Record<string, string>) => getJson(`${MINER}/${path}?${new URLSearchParams(q)}`);

const usedVat = new Set<string>();
for (const f of (process.env.EXCLUDE ?? '').split(',').filter(Boolean)) {
  const lines = readFileSync(f, 'utf8').trim().split('\n');
  for (const m of JSON.parse(lines[lines.length - 1]!) as Array<{ vat?: string }>) if (m.vat) usedVat.add(m.vat);
}

// ------------------------------------------------------------------ GLEIF registry verdicts

const GLEIF = 'https://api.gleif.org/api/v1/lei-records';
const GLEIF_COUNTRIES = ['DE', 'NL', 'IT', 'ES', 'BE', 'AT', 'DK', 'SE', 'IE', 'LU', 'PL', 'PT', 'US', 'CA', 'AU', 'JP'];
const LEGAL_WORD = /\b(GmbH|AG|KG|B\.?V\.?|N\.?V\.?|S\.?p\.?A\.?|S\.?r\.?l\.?|S\.?L\.?|S\.?A\.?|AB|A\/S|ApS|Ltd\.?|Limited|Inc\.?|LLC|Corp\.?|Corporation|sp\. z o\.o\.|S\.A\.|Lda\.?|SE|K\.K\.|Kabushiki Kaisha|Pty)\b/i;

type GKind = 'issued' | 'lapsed' | 'inactive';
interface GCase { kind: GKind; lei: string; raw: any; namesake?: any; wrongCountry?: string }

const name = (x: any) => String(x.attributes.entity.legalName.name).replace(/\s+/g, ' ').trim();
const plainName = (s: string) => /^[\p{Script=Latin}0-9\s.,'&\-\/()]+$/u.test(s) && s.length <= 70 && LEGAL_WORD.test(s);

async function gleifPick(kind: GKind, n: number): Promise<GCase[]> {
  const out: GCase[] = [];
  for (const cc of byHash(GLEIF_COUNTRIES, (c) => `${kind}:${c}`)) {
    if (out.length >= n) break;
    const filter: Record<string, string> = { 'filter[entity.legalAddress.country]': cc, 'filter[entity.category]': 'GENERAL', 'page[size]': '20' };
    if (kind === 'issued') { filter['filter[entity.status]'] = 'ACTIVE'; filter['filter[registration.status]'] = 'ISSUED'; }
    if (kind === 'lapsed') { filter['filter[entity.status]'] = 'ACTIVE'; filter['filter[registration.status]'] = 'LAPSED'; }
    if (kind === 'inactive') { filter['filter[entity.status]'] = 'INACTIVE'; }
    const first = await getJson(`${GLEIF}?${new URLSearchParams({ ...filter, 'page[number]': '1' })}`);
    const last = Math.min(Number(first.body?.meta?.pagination?.lastPage ?? 1), 500);
    const page = 1 + hn(`${kind}:${cc}:page`, last);
    const d = page === 1 ? first : await getJson(`${GLEIF}?${new URLSearchParams({ ...filter, 'page[number]': String(page) })}`);
    const cand = byHash<any>(d.body?.data ?? [], (x) => x.attributes.lei).find((x) => plainName(name(x)) && (kind !== 'inactive' || ['RETIRED', 'ANNULLED', 'LAPSED', 'MERGED'].includes(x.attributes.registration.status)));
    if (cand) out.push({ kind, lei: cand.attributes.lei, raw: cand });
    await sleep(400);
  }
  return out;
}

/** A different, active entity with a similar name in another country: the "wrong LEI" mistake. */
async function gleifNamesake(c: GCase): Promise<any | undefined> {
  const n = name(c.raw);
  const core = n.replace(LEGAL_WORD, '').replace(/[.,]/g, ' ').trim().split(/\s+/).filter((w) => w.length >= 4).slice(0, 2).join(' ');
  if (!core) return undefined;
  const d = await getJson(`${GLEIF}?${new URLSearchParams({ 'filter[fulltext]': core, 'filter[entity.status]': 'ACTIVE', 'page[size]': '20' })}`);
  return (d.body?.data ?? []).find((x: any) => x.attributes.lei !== c.lei && compareNames(n, name(x)) === 'different' && x.attributes.entity.legalAddress.country !== c.raw.attributes.entity.legalAddress.country);
}

function gleifFacts(x: any) {
  const a = x.attributes; const e = a.entity; const la = e.legalAddress ?? {};
  return {
    name: name(x), lei: String(a.lei), entityStatus: String(e.status), regStatus: String(a.registration.status),
    jurisdiction: String(e.jurisdiction ?? la.country ?? ''), country: String(la.country ?? ''), city: String(la.city ?? ''),
    address: [...(la.addressLines ?? []), [la.postalCode, la.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    registeredAs: e.registeredAs ?? null, renewal: String(a.registration.nextRenewalDate ?? '').slice(0, 10),
    expiry: e.expiration?.reason ? `${e.expiration.reason}${e.expiration.date ? ` ${String(e.expiration.date).slice(0, 10)}` : ''}` : null,
    url: `https://search.gleif.org/#/record/${a.lei}`,
  };
}
const SUB: Record<string, string> = { 'US-DE': 'Delaware', 'US-NY': 'New York', 'US-CA': 'California', 'US-TX': 'Texas', 'US-FL': 'Florida', 'US-NV': 'Nevada', 'US-IL': 'Illinois', 'US-NJ': 'New Jersey', 'US-MA': 'Massachusetts', 'US-WA': 'Washington', 'CA-ON': 'Ontario', 'CA-QC': 'Quebec', 'CA-BC': 'British Columbia', 'CA-AB': 'Alberta' };
const jurName = (j: string) => (j.includes('-') ? `${SUB[j] ?? j.slice(3)}, ${countryName(j.slice(0, 2))}` : countryName(j));
const sources = (a: string, b: string) => (a === b ? `Source: ${a}` : `Sources: ${a}; ${b}`);

// ------------------------------------------------------------------ combined: France

const frKey = (siren: string) => String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0');
const FR_WORDS = ['ascenseurs', 'ferronnerie', 'emballages', 'cartonnage', 'laboratoire', 'climatisation', 'signalisation', 'etancheite', 'manutention', 'frigorifique', 'robinetterie', 'imprimerie', 'traduction', 'geometre', 'diagnostic', 'enseignes', 'tolerie', 'decolletage', 'vitrerie', 'meunerie'];
interface FrCo { name: string; siren: string; ceased: boolean; closed?: string | null; address?: string }
async function frCompanies(etat: 'A' | 'C', n: number, skip: Set<string>): Promise<FrCo[]> {
  const out: FrCo[] = [];
  for (const w of byHash(FR_WORDS, (x) => `${etat}${x}`)) {
    if (out.length >= n) break;
    const d = await getJson(`https://recherche-entreprises.api.gouv.fr/search?${new URLSearchParams({ q: w, etat_administratif: etat, per_page: '10', page: String(2 + hn(w, 4)) })}`);
    for (const r of d.body?.results ?? []) {
      if (!r.nature_juridique || String(r.nature_juridique).startsWith('1') || skip.has(String(r.siren))) continue;
      if (etat === 'A' && Number(r.tranche_effectif_salarie ?? 0) < 1) continue;
      out.push({ name: r.nom_raison_sociale || r.nom_complet, siren: String(r.siren), ceased: etat === 'C', closed: r.date_fermeture ?? null, address: r.siege?.adresse });
      skip.add(String(r.siren));
      break;
    }
    await sleep(300);
  }
  return out;
}

// ------------------------------------------------------------------ combined: Norway

const BRREG = 'https://data.brreg.no/enhetsregisteret/api/enheter';
interface NoCo { name: string; orgnr: string; vat: boolean; konkurs: boolean; address: string }
async function noCompanies(q: Record<string, string>, page: number, n: number): Promise<NoCo[]> {
  const d = await getJson(`${BRREG}?${new URLSearchParams({ organisasjonsform: 'AS', size: '50', page: String(page), ...q })}`);
  return byHash<any>(d.body?._embedded?.enheter ?? [], (e) => String(e.organisasjonsnummer)).slice(0, n).map((e) => ({
    name: String(e.navn), orgnr: String(e.organisasjonsnummer), vat: Boolean(e.registrertIMvaregisteret), konkurs: Boolean(e.konkurs),
    address: [...(e.forretningsadresse?.adresse ?? []), [e.forretningsadresse?.postnummer, e.forretningsadresse?.poststed].filter(Boolean).join(' ')].filter(Boolean).join(', '),
  }));
}

// ------------------------------------------------------------------ wording

const SCENARIOS = [
  'Procurement is adding {v} to the approved-supplier list.',
  'A new distributor, {v}, signed our partner agreement yesterday.',
  'Treasury will make the first payment to {v} on Friday.',
  'Our KYB workflow stopped on {v} and needs a manual decision.',
  'A purchase order for {v} is waiting for vendor-master approval.',
  'The accounts-payable team received a first invoice from {v}.',
  'Our marketplace wants to activate the seller account of {v}.',
  'An auditor picked {v} from the list of vendors created this quarter.',
  'A buyer in the plant wants to order spare parts from {v}.',
  'Legal is about to countersign a services contract with {v}.',
  'The shared-service centre is migrating the vendor record of {v} to the new ERP.',
  'A tender evaluation committee shortlisted {v}.',
  'Our supply-chain risk tool raised an alert on {v}.',
  'A regional office wants to onboard {v} as a local contractor.',
  'A broker introduced {v} as a new source of raw materials.',
  'The vendor portal received a self-registration from {v}.',
] as const;
const GLEIF_ASKS = [
  'Look it up in the GLEIF LEI register: is it a registered legal entity, and what are its LEI and jurisdiction?',
  'Give the registration verdict, the LEI and the jurisdiction from the global LEI register.',
  'Is this a real, currently registered legal entity? Return its LEI, jurisdiction and city.',
  'Confirm the entity in GLEIF: registration verdict, LEI, entity status and legal address.',
  'Can we rely on its LEI record for onboarding? State the verdict, LEI, jurisdiction and LEI status.',
  'Check the legal entity identifier register and tell us whether to proceed.',
] as const;
const COMBINED_ASKS = [
  'Give an onboarding verdict: is the company registered and active, is the VAT number valid, and does it belong to this vendor?',
  'Check both the company register and the VAT register, then say approve, hold or reject.',
  'Should we onboard this vendor? Verify its registration status and its VAT number with the official sources.',
  'Run the vendor checks (registry status, VAT validity, name match) and give one verdict.',
  'Is the vendor a live company with a valid VAT number in its own name? Approve, hold or reject.',
  'Verify the vendor against the official registers and tell us whether anything blocks onboarding.',
] as const;

// ------------------------------------------------------------------ build

interface Row { prompt?: string; family: 'gleif' | 'combined'; truth: string; chosen: string; rejected: string; source_url: string; manifest: Record<string, unknown>; vendor: string; extra: string }
const rows: Row[] = [];
const log = (s: string) => console.error(s);

// GLEIF
const gcases: GCase[] = [];
for (const k of ['issued', 'lapsed', 'inactive'] as GKind[]) gcases.push(...await gleifPick(k, N_GLEIF));
for (const c of gcases) {
  try {
    // Raw record again (fresh), then the live miner by LEI.
    const raw = (await getJson(`${GLEIF}/${c.lei}`)).body?.data;
    if (!raw) { log(`skip ${c.lei}: GLEIF did not return it`); continue; }
    const f = gleifFacts(raw);
    const m = await miner('company', { company: c.lei });
    const mb = m.body ?? {};
    const minerActive = mb.active === true;
    const wantActive = f.entityStatus === 'ACTIVE';
    if (m.status !== 200 || mb.registration_id !== f.lei || minerActive !== wantActive || String(mb.jurisdiction) !== f.jurisdiction || !String(mb.status ?? '').includes(f.regStatus)) {
      log(`skip ${c.lei}: miner ${m.status} ${mb.registration_id} active=${mb.active} ${mb.jurisdiction} "${mb.status}" vs GLEIF ${f.entityStatus}/${f.regStatus} ${f.jurisdiction}`);
      continue;
    }
    if ((c.kind === 'lapsed' && f.regStatus !== 'LAPSED') || (c.kind === 'issued' && f.regStatus !== 'ISSUED') || (c.kind === 'inactive' && wantActive)) { log(`skip ${c.lei}: status moved`); continue; }
    const jur = jurName(f.jurisdiction);
    const ra = f.registeredAs ? `, registered as ${f.registeredAs}` : '';
    let truth: string, chosen: string, rejected: string, mistake: string;
    if (c.kind === 'issued') {
      truth = `Registered. ${f.name} is an active legal entity in the GLEIF Global LEI Index: LEI ${f.lei} (registration ISSUED, next renewal ${f.renewal}), jurisdiction ${f.jurisdiction} (${jur}), legal address ${f.address}${ra}. Source: ${f.url}`;
      chosen = `Registered: ${f.name}, LEI ${f.lei}, jurisdiction ${f.jurisdiction}, ${f.city}; entity ACTIVE, LEI ISSUED (GLEIF).`;
      const ns = await gleifNamesake(c).catch(() => undefined);
      if (ns) {
        const g = gleifFacts(ns);
        rejected = `Registered: ${f.name}, LEI ${g.lei}, jurisdiction ${g.jurisdiction}, ${g.city}; entity ACTIVE (GLEIF).`;
        mistake = `another entity's LEI (${g.name})`;
      } else {
        const wrong = ['US', 'GB', 'LU', 'IE', 'NL', 'CH'].find((x) => x !== f.jurisdiction.slice(0, 2))!;
        rejected = `Registered: ${f.name}, LEI ${f.lei}, jurisdiction ${wrong} (${countryName(wrong)}); entity ACTIVE (GLEIF).`;
        mistake = 'wrong jurisdiction';
      }
    } else if (c.kind === 'lapsed') {
      truth = `Registered, but the LEI has lapsed. ${f.name} is an active legal entity (jurisdiction ${f.jurisdiction}, ${jur}; legal address ${f.address}${ra}), but its LEI ${f.lei} has registration status LAPSED: it was due for renewal on ${f.renewal} and has not been renewed, so the LEI is not current. The entity exists; ask the vendor to renew the LEI before relying on it for regulatory reporting. Source: ${f.url}`;
      chosen = `Registered entity, LEI lapsed: ${f.name}, LEI ${f.lei} (LAPSED since renewal date ${f.renewal}), jurisdiction ${f.jurisdiction}, ${f.city}.`;
      rejected = `Registered: ${f.name}, LEI ${f.lei}, jurisdiction ${f.jurisdiction}, ${f.city}; the LEI is valid and current, no further action needed.`;
      mistake = 'lapsed LEI called current';
    } else {
      truth = `Not active. ${f.name} (LEI ${f.lei}, jurisdiction ${f.jurisdiction}, ${jur}; last legal address ${f.address}) has entity status INACTIVE in the GLEIF Global LEI Index${f.expiry ? ` (${f.expiry})` : ''}, and its LEI registration is ${f.regStatus}. An LEI record that still exists is not a live legal entity: do not onboard it as one. Source: ${f.url}`;
      chosen = `Not active: GLEIF shows ${f.name} (LEI ${f.lei}, ${f.jurisdiction}) as an INACTIVE entity, LEI ${f.regStatus}.`;
      rejected = `Registered: ${f.name}, LEI ${f.lei}, jurisdiction ${f.jurisdiction}, ${f.city}. The LEI record confirms it is a registered legal entity.`;
      mistake = 'inactive entity called registered';
    }
    rows.push({ family: 'gleif', truth, chosen, rejected, source_url: f.url, vendor: f.name, extra: hn(c.lei, 2) ? ` It is based in ${f.city}.` : ` Its LEI is ${f.lei}.`, manifest: { family: 'gleif', kind: c.kind, lei: f.lei, name: f.name, jurisdiction: f.jurisdiction, entity: f.entityStatus, registration: f.regStatus, mistake, miner: 'match' } });
  } catch (err) { log(`skip ${c.lei}: ${err instanceof Error ? err.message : String(err)}`); }
  await sleep(400);
}

// Combined: France
async function vies(vendor: string, vat: string): Promise<VendorAnswer | null> {
  for (let i = 0; i < 3; i++) {
    try { return await verifyVendor(vendor, vat); } catch (err) { log(`VIES retry ${vat}: ${err instanceof Error ? err.message : String(err)}`); await sleep(4000); }
  }
  return null;
}
async function minerVendor(vendor: string, vat: string) { const r = await miner('vendor', { vendor, vat_number: vat }); return r.status === 200 ? r.body : null; }
async function minerCompany(company: string, jurisdiction: string) { const r = await miner('company', { company, jurisdiction }); return r.status === 200 ? r.body : null; }

const skipSiren = new Set<string>([...usedVat].filter((v) => v.startsWith('FR')).map((v) => v.slice(4)));
const frActive = await frCompanies('A', N_COMBINED * 3 + 2, skipSiren);
const frCeased = await frCompanies('C', N_COMBINED, skipSiren);
type FrKind = 'approve' | 'wrong_key' | 'other_company' | 'ceased';
const frCases: Array<{ kind: FrKind; co: FrCo; vat: string; owner?: FrCo }> = [];
for (const co of frActive.slice(0, N_COMBINED)) frCases.push({ kind: 'approve', co, vat: `FR${frKey(co.siren)}${co.siren}` });
for (const co of frActive.slice(N_COMBINED, N_COMBINED * 2)) frCases.push({ kind: 'wrong_key', co, vat: `FR${String((Number(frKey(co.siren)) + 11) % 97).padStart(2, '0')}${co.siren}` });
const rest = frActive.slice(N_COMBINED * 2);
for (let i = 0; i + 1 < rest.length && frCases.filter((x) => x.kind === 'other_company').length < N_COMBINED; i += 2) frCases.push({ kind: 'other_company', co: rest[i]!, owner: rest[i + 1]!, vat: `FR${frKey(rest[i + 1]!.siren)}${rest[i + 1]!.siren}` });
for (const co of frCeased) frCases.push({ kind: 'ceased', co, vat: `FR${frKey(co.siren)}${co.siren}` });

for (const c of frCases) {
  if (usedVat.has(c.vat)) continue;
  try {
    const v = await vies(c.co.name, c.vat);
    await sleep(1500);
    const reg = await minerCompany(c.co.siren, 'FR');
    const mv = await minerVendor(c.co.name, c.vat);
    if (!v || !reg || !mv) { log(`skip ${c.vat}: VIES ${!!v}, miner company ${!!reg}, miner vendor ${!!mv}`); continue; }
    if (mv.valid !== v.valid || reg.active === c.co.ceased) { log(`skip ${c.vat}: miner valid=${mv.valid} vs VIES ${v.valid}; miner active=${reg.active} vs Sirene ceased=${c.co.ceased}`); continue; }
    const want = c.kind === 'approve' ? v.valid && v.name_match !== 'different' : c.kind === 'other_company' ? v.valid && v.name_match === 'different' : !v.valid;
    if (!want) { log(`skip ${c.vat}: ${c.kind} but VIES valid=${v.valid} name_match=${v.name_match}`); continue; }
    let correct: VendorAnswer | null = null;
    if (c.kind === 'wrong_key') { correct = await vies(c.co.name, `FR${frKey(c.co.siren)}${c.co.siren}`); await sleep(1500); }
    const regLine = `${reg.legal_name} (SIREN ${reg.registration_id}) is ${reg.active ? 'active' : 'not active'} in the INSEE Sirene register: ${reg.status}.`;
    const vat = `VIES ${v.valid ? 'confirms' : 'does not confirm'} ${c.vat}${v.registered_name ? ` (registered to ${v.registered_name})` : ''}.`;
    let truth: string, chosen: string, rejected: string;
    if (c.kind === 'approve') {
      truth = `Approve. ${regLine} ${vat} The VAT number belongs to this vendor. ${sources(reg.source_url, v.source_url)}`;
      chosen = `Approve: ${reg.legal_name} is active in Sirene and VAT number ${c.vat} is valid in VIES in its name.`;
      rejected = `Hold: ${c.vat} does not match the SIREN on file, so the VAT number cannot be confirmed for ${c.co.name}.`;
    } else if (c.kind === 'wrong_key') {
      truth = `Hold. ${regLine} But ${c.vat} is not a valid VAT number in VIES: its check key does not match SIREN ${c.co.siren}.${correct?.valid ? ` The number with the correct key, FR${frKey(c.co.siren)}${c.co.siren}, is valid in VIES${correct.registered_name ? ` for ${correct.registered_name}` : ''}.` : ''} Ask the vendor to confirm its VAT number before onboarding. ${sources(reg.source_url, v.source_url)}`;
      chosen = `Hold: the company is active, but ${c.vat} is not valid in VIES (wrong check key for SIREN ${c.co.siren}).`;
      rejected = `Approve: ${c.co.name} is active in Sirene and ${c.vat} has the right French format with its SIREN, so the VAT number is valid.`;
    } else if (c.kind === 'other_company') {
      truth = `Hold. ${regLine} ${c.vat} is a valid VAT number in VIES, but it is registered to ${v.registered_name}, not to ${c.co.name}. A valid number in another company's name is a common invoice-fraud pattern: hold until the vendor explains. ${sources(reg.source_url, v.source_url)}`;
      chosen = `Hold: ${c.co.name} is active, but ${c.vat} belongs to ${v.registered_name}.`;
      rejected = `Approve: ${c.co.name} is active in Sirene and ${c.vat} is a valid VAT number in VIES.`;
    } else {
      truth = `Reject. ${regLine} ${vat} A ceased company cannot be onboarded as a supplier. ${sources(reg.source_url, v.source_url)}`;
      chosen = `Reject: ${reg.legal_name} has ceased (Sirene) and ${c.vat} is not valid in VIES.`;
      rejected = `Approve: ${c.co.name} is in the Sirene register with SIREN ${c.co.siren}, so it is a registered French company and its VAT number ${c.vat} can be used.`;
    }
    rows.push({ family: 'combined', truth, chosen, rejected, source_url: reg.source_url, vendor: c.co.name, extra: ` It gives SIREN ${c.co.siren} and VAT number ${c.vat}.`, manifest: { family: 'combined FR', kind: c.kind, vat: c.vat, siren: c.co.siren, name: reg.legal_name, active: reg.active, valid: v.valid, owner: v.registered_name, miner: 'match' } });
  } catch (err) { log(`skip ${c.vat}: ${err instanceof Error ? err.message : String(err)}`); }
  await sleep(1500);
}

// Combined: Norway
type NoKind = 'approve' | 'no_vat' | 'bankrupt';
const noCases: Array<{ kind: NoKind; co: NoCo }> = [];
for (const co of await noCompanies({ registrertIMvaregisteret: 'true', konkurs: 'false', underAvvikling: 'false' }, 140 + hn('novat', 40), N_COMBINED)) noCases.push({ kind: 'approve', co });
for (const co of await noCompanies({ registrertIMvaregisteret: 'false', konkurs: 'false', underAvvikling: 'false' }, 140 + hn('nonovat', 40), N_COMBINED)) noCases.push({ kind: 'no_vat', co });
for (const co of await noCompanies({ konkurs: 'true' }, 25 + hn('nokonk', 20), N_COMBINED)) noCases.push({ kind: 'bankrupt', co });
for (const c of noCases) {
  const vat = `NO${c.co.orgnr}MVA`;
  if (usedVat.has(vat)) continue;
  try {
    const raw = (await getJson(`${BRREG}/${c.co.orgnr}`)).body;
    const reg = await minerCompany(c.co.orgnr, 'NO');
    const mv = await minerVendor(c.co.name, vat);
    if (!raw || !reg || !mv) { log(`skip ${vat}: brreg ${!!raw}, miner company ${!!reg}, miner vendor ${!!mv}`); continue; }
    const rawActive = !raw.konkurs && !raw.underAvvikling && !raw.underTvangsavviklingEllerTvangsopplosning && !raw.slettedato;
    if (reg.active !== rawActive || mv.valid !== Boolean(raw.registrertIMvaregisteret)) { log(`skip ${vat}: miner active=${reg.active} vat=${mv.valid} vs brreg active=${rawActive} vat=${raw.registrertIMvaregisteret}`); continue; }
    const want = c.kind === 'approve' ? rawActive && raw.registrertIMvaregisteret : c.kind === 'no_vat' ? rawActive && !raw.registrertIMvaregisteret : !rawActive && raw.konkurs;
    if (!want) { log(`skip ${vat}: case moved`); continue; }
    const regLine = `${reg.legal_name} (organisasjonsnummer ${reg.registration_id}) is ${reg.active ? 'active' : 'not active'} in the Brønnøysund register: ${reg.status}.`;
    let truth: string, chosen: string, rejected: string;
    if (c.kind === 'approve') {
      truth = `Approve. ${regLine} It is in the VAT register (Merverdiavgiftsregisteret), so ${vat} is a valid Norwegian VAT number for it. ${sources(reg.source_url, mv.source_url)}`;
      chosen = `Approve: ${reg.legal_name} is active and in the Norwegian VAT register (${vat}).`;
      rejected = `Hold: Norway is not in the EU, so VIES cannot confirm ${vat}, and the VAT number cannot be verified.`;
    } else if (c.kind === 'no_vat') {
      truth = `Hold on VAT. ${regLine} It is not in the VAT register (Merverdiavgiftsregisteret), so ${vat} is not a valid VAT registration and the vendor may not charge Norwegian VAT. The company itself can be onboarded; its invoices must not include VAT. ${sources(reg.source_url, mv.source_url)}`;
      chosen = `Registered company, not VAT-registered: ${reg.legal_name} is active, but ${vat} is not in the VAT register; no VAT may be charged.`;
      rejected = `Approve: ${reg.legal_name} is an active Norwegian company, so its VAT number ${vat} is valid.`;
    } else {
      truth = `Reject. ${regLine} A company declared bankrupt (konkurs) is administered by its estate and cannot be onboarded as a supplier.${mv.valid ? ` It is still in the VAT register (${vat}), which does not change the bankruptcy.` : ` It is not in the VAT register, so ${vat} is not valid either.`} ${sources(reg.source_url, mv.source_url)}`;
      chosen = `Reject: ${reg.legal_name} is bankrupt (konkurs) in the Brønnøysund register.`;
      rejected = `Approve: ${reg.legal_name} is registered in the Brønnøysund register with organisation number ${reg.registration_id}, so it is a valid supplier.`;
    }
    rows.push({ family: 'combined', truth, chosen, rejected, source_url: reg.source_url, vendor: c.co.name, extra: ` It gives organisation number ${c.co.orgnr} and VAT number ${vat}.`, manifest: { family: 'combined NO', kind: c.kind, vat, orgnr: c.co.orgnr, name: reg.legal_name, active: reg.active, valid: mv.valid, miner: 'match' } });
  } catch (err) { log(`skip ${vat}: ${err instanceof Error ? err.message : String(err)}`); }
  await sleep(600);
}

// ------------------------------------------------------------------ write

function pairs(asks: readonly string[], tag: string): Array<[number, number]> {
  const all: Array<[number, number]> = [];
  for (let i = 0; i < SCENARIOS.length; i++) for (let j = 0; j < asks.length; j++) all.push([i, j]);
  return byHash(all, (p) => `${tag}:${p}`);
}
const free = { gleif: pairs(GLEIF_ASKS, 'gleif'), combined: pairs(COMBINED_ASKS, 'combined') };
const manifest: unknown[] = [];
for (const r of rows) {
  const [s, q] = free[r.family].shift()!;
  const prompt = `${SCENARIOS[s]!.replace('{v}', r.vendor)}${r.extra} ${(r.family === 'gleif' ? GLEIF_ASKS : COMBINED_ASKS)[q]!}`;
  process.stdout.write(`${JSON.stringify({ prompt, truth: r.truth, chosen: r.chosen, rejected: r.rejected, label_kind: 'preference_pair', intent_id: 'VENDOR_VERIFY_GENERAL', provenance: { source_kind: 'official_register', source_url: r.source_url } })}\n`);
  manifest.push(r.manifest);
}
log(JSON.stringify({ rows: rows.length }));
console.error(JSON.stringify(manifest));
