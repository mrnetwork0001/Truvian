/**
 * The two intents the registry miner serves:
 *
 *   CORPORATE_REGISTRY_LOOKUP_GENERAL  company + jurisdiction -> is it active?
 *   VENDOR_VERIFY_GENERAL              vendor + VAT number   -> is the VAT number valid,
 *                                      and is it registered to that vendor?
 *
 * Every answer comes from one official register read at request time and
 * names it. A company the register does not hold is "not found", never
 * "inactive"; a register that cannot be reached is an error, never "invalid".
 */
import { compareNames, coreKey, countryName, parseJurisdiction, type Jurisdiction, type NameMatch } from './names.js';
import {
  aresById, aresByName, brregById, brregByName, gleifByLei, gleifSearch, prh, sirene, type RegistryRecord,
  companiesHouseById, companiesHouseByName, ukCompanyNumber, zefixSearch,
} from './sources.js';
import { checkVat } from './vat.js';

export class LookupInputError extends Error {}
export class NotFoundError extends Error {
  constructor(message: string, readonly closest: string[] = []) { super(message); }
}

export const MAX_INPUT_BYTES = 200;

const LEI_RE = /\b([0-9A-Z]{18}[0-9]{2})\b/;

/** Split "Siemens AG (HRB 6684)" into a name and an identifier. */
export function splitCompany(raw: string): { name: string; id: string | null } {
  const s = raw.replace(/\s+/g, ' ').trim();
  const paren = /\(([^)]*\d[^)]*)\)/.exec(s);
  if (paren) return { name: s.replace(paren[0], '').trim(), id: paren[1]!.trim() };
  // Mostly digits (an identifier on its own): "923 609 016", "HRB 6684", "0112038-9".
  if (/^[A-Z]{0,4}[\s.\-]?[0-9][0-9 .\-/]{3,}[A-Z]?$/i.test(s)) return { name: '', id: s };
  const tail = /^(.*?)[,;]?\s+(?:no\.?|nr\.?|number|id|reg(?:istration)?(?: no\.?)?)?\s*#?([0-9][0-9 .\-/]{5,})$/i.exec(s);
  if (tail && /[a-z]/i.test(tail[1]!)) return { name: tail[1]!.trim(), id: tail[2]!.trim() };
  return { name: s, id: null };
}

const digits = (s: string) => s.replace(/\D/g, '');

/** A looser comparison for the "closest" hint and vendor checks: one name's words contain the other's. */
function wordsContain(a: string, b: string): boolean {
  const A = coreKey(a).split(' ').filter(Boolean);
  const B = new Set(coreKey(b).split(' ').filter(Boolean));
  return A.length > 0 && A.every((w) => B.has(w));
}

interface Lookup {
  record: RegistryRecord;
  matched_by: 'identifier' | 'exact_name' | 'name_other_legal_form';
  name_given: string;
  name_match: NameMatch | null;
  other_matches: Array<Pick<RegistryRecord, 'legal_name' | 'registration_id' | 'active'>>;
  /** Set when the company was found registered in another state or province of the country named. */
  jurisdiction_note?: string;
}

function pickByName(name: string, rows: RegistryRecord[], where: string): Omit<Lookup, 'name_given'> {
  const scored = rows.map((r) => ({ r, m: compareNames(name, r.legal_name) })).filter((x) => x.m !== 'different');
  if (scored.length === 0) {
    const closest = rows.filter((r) => wordsContain(name, r.legal_name)).slice(0, 3).map((r) => `${r.legal_name} (${r.registration_id})`);
    throw new NotFoundError(`${where} holds no company named "${name}"`, closest);
  }
  // Exact names before other legal forms; then the register's active entity (a live company and its
  // struck-off namesake share a name, and the caller almost always means the live one).
  scored.sort((a, b) => (a.m === b.m ? 0 : a.m === 'exact' ? -1 : 1) || Number(b.r.active) - Number(a.r.active));
  const best = scored[0]!;
  return {
    record: best.r,
    matched_by: best.m === 'exact' ? 'exact_name' : 'name_other_legal_form',
    name_match: best.m,
    other_matches: scored.slice(1, 6).map(({ r }) => ({ legal_name: r.legal_name, registration_id: r.registration_id, active: r.active })),
  };
}

async function byIdentifier(j: Jurisdiction, id: string): Promise<RegistryRecord[] | null> {
  const d = digits(id);
  switch (j.country) {
    case 'NO':
      if (d.length === 9) { const r = await brregById(d); return r ? [r] : []; }
      return null;
    case 'FR': {
      const siren = d.length === 14 ? d.slice(0, 9) : d.length === 11 && /^FR/i.test(id.trim()) ? d.slice(2) : d.length === 9 ? d : null;
      if (!siren) return null;
      return (await sirene(siren)).filter((r) => r.registration_id === siren);
    }
    case 'CZ':
      if (d.length >= 6 && d.length <= 8) { const r = await aresById(d); return r ? [r] : []; }
      return null;
    case 'FI': {
      const m = /(\d{7})-?(\d)/.exec(id);
      return m ? prh({ businessId: `${m[1]}-${m[2]}` }) : null;
    }
    case 'GB': {
      const n = ukCompanyNumber(id);
      if (!n) return null;
      const r = await companiesHouseById(n);
      return r ? [r] : [];
    }
    case 'CH': {
      const m = /CHE[\s.\-]?(\d{3})[\s.]?(\d{3})[\s.]?(\d{3})/i.exec(id) ?? (d.length === 9 ? [d, d.slice(0, 3), d.slice(3, 6), d.slice(6)] : null);
      return m ? (await zefixSearch(`CHE-${m[1]}.${m[2]}.${m[3]}`)) : null;
    }
    default: {
      const rows = await gleifSearch({ registeredAs: id.trim(), country: j.country, ...(j.sub ? { sub: j.sub } : {}) });
      if (rows.length === 0 && d && d !== id.trim()) return gleifSearch({ registeredAs: d, country: j.country, ...(j.sub ? { sub: j.sub } : {}) });
      return rows;
    }
  }
}

async function byName(j: Jurisdiction, name: string): Promise<RegistryRecord[]> {
  switch (j.country) {
    case 'NO': return brregByName(name);
    case 'FR': return sirene(name);
    case 'CZ': return aresByName(name);
    case 'FI': return prh({ name });
    // The national register first; GLEIF too when it holds no company of that name
    // (Zefix's search is accent-sensitive: "Nestle S.A." finds nothing, GLEIF finds Nestlé S.A.).
    case 'GB':
    case 'CH': {
      const rows = j.country === 'GB' ? await companiesHouseByName(name) : await zefixSearch(name);
      if (rows.some((r) => compareNames(name, r.legal_name) !== 'different')) return rows;
      return [...(await gleifSearch({ name, country: j.country })), ...rows];
    }
    default: return gleifSearch({ name, country: j.country, ...(j.sub ? { sub: j.sub } : {}) });
  }
}

function registerName(j: Jurisdiction): string {
  switch (j.country) {
    case 'NO': return 'The Brønnøysund register';
    case 'FR': return 'The INSEE Sirene register';
    case 'CZ': return 'ARES (Czech business register)';
    case 'FI': return 'The Finnish trade register (PRH)';
    case 'GB': return 'Companies House';
    case 'CH': return 'Zefix (Swiss commercial register)';
    default: return `The GLEIF Global LEI Index for ${j.label}`;
  }
}

export async function lookupCompany(companyRaw: unknown, jurisdictionRaw: unknown): Promise<Lookup> {
  const company = typeof companyRaw === 'string' ? companyRaw.replace(/\s+/g, ' ').trim() : '';
  const jurisdictionText = typeof jurisdictionRaw === 'string' ? jurisdictionRaw.trim() : '';
  if (!company) throw new LookupInputError('company is required: a company name or registry identifier');
  if (Buffer.byteLength(company) > MAX_INPUT_BYTES) throw new LookupInputError(`company is longer than ${MAX_INPUT_BYTES} bytes`);

  const lei = LEI_RE.exec(company.toUpperCase())?.[1];
  if (lei) {
    const r = await gleifByLei(lei);
    if (!r) throw new NotFoundError(`GLEIF holds no LEI ${lei}`);
    return { record: r, matched_by: 'identifier', name_given: company.replace(lei, '').trim(), name_match: null, other_matches: [] };
  }

  if (!jurisdictionText) throw new LookupInputError('jurisdiction is required: the country of registration (name or ISO code), or a US state / Canadian province');
  const j = parseJurisdiction(jurisdictionText);
  if (!j) throw new LookupInputError(`"${jurisdictionText}" is not a country or jurisdiction we recognise; use a country name or ISO code`);

  const { name, id } = splitCompany(company);
  if (id) {
    const rows = await byIdentifier(j, id);
    if (rows) {
      if (rows.length === 0) throw new NotFoundError(`${registerName(j)} holds no company with the identifier ${id}`);
      if (rows.length === 1 || !name) {
        const r = rows[0]!;
        return { record: r, matched_by: 'identifier', name_given: name, name_match: name ? compareNames(name, r.legal_name) : null, other_matches: rows.slice(1, 6).map((x) => ({ legal_name: x.legal_name, registration_id: x.registration_id, active: x.active })) };
      }
      // German HRB numbers repeat across courts: the name decides.
      return { ...pickByName(name, rows, `${registerName(j)} (identifier ${id})`), name_given: name };
    }
  }
  const query = name || company;
  const rows = await byName(j, query);
  try {
    return { ...pickByName(query, rows, registerName(j)), name_given: query };
  } catch (err) {
    // A US state or Canadian province named for a company registered in another one ("Apple Inc." in
    // Delaware: Apple is a California corporation). The country's other registrations are searched by the
    // same exact-name rule, and the answer says where the company is registered. Not found anywhere in the
    // country is still not found.
    if (!(err instanceof NotFoundError) || !j.sub) throw err;
    const wider = await gleifSearch({ name: query, country: j.country });
    let found: Omit<Lookup, 'name_given'>;
    try { found = pickByName(query, wider.filter((r) => r.jurisdiction !== j.sub), registerName(j)); } catch { throw err; }
    return { ...found, name_given: query, jurisdiction_note: `${found.record.legal_name} is registered in ${found.record.jurisdiction}; no company of that name is registered in ${j.label === j.sub ? j.sub : `${j.label} (${j.sub})`}.` };
  }
}

export interface CorporateAnswer {
  answer: string;
  brief: string;
  legal_name: string;
  registration_id: string;
  id_kind: string;
  active: boolean;
  status: string;
  jurisdiction: string;
  registered_address: string | null;
  incorporated: string | null;
  registered_as: string | null;
  matched_by: Lookup['matched_by'];
  name_given: string;
  other_matches: Lookup['other_matches'];
  jurisdiction_note?: string;
  source: string;
  source_url: string;
  checked_on: string;
}

export function corporateAnswer(l: Lookup, today = new Date().toISOString().slice(0, 10)): CorporateAnswer {
  const r = l.record;
  const idText = `${r.id_kind} ${r.registration_id}${r.registered_as ? `, registered as ${r.registered_as}` : ''}`;
  const verdict = r.active ? 'Active' : 'Not active';
  const parts = [
    `${verdict}: ${r.legal_name} (${idText}, ${countryName(r.jurisdiction.slice(0, 2))}${r.jurisdiction.length > 2 ? ` ${r.jurisdiction}` : ''}) is ${r.active ? 'active' : 'not active'} in the ${r.source}: ${r.status}.`,
    l.jurisdiction_note ? `Note: ${l.jurisdiction_note}` : '',
    r.registered_address ? `Registered address: ${r.registered_address}.` : '',
    r.incorporated ? `${r.incorporated_kind === 'registered' ? 'Registered' : 'Incorporated'} ${r.incorporated}.` : '',
    l.name_given && l.name_match === 'different' ? `Note: the name given, "${l.name_given}", differs from the registered name.` : '',
    l.other_matches.length ? `Other entries with the same name: ${l.other_matches.map((o) => `${o.legal_name} (${o.registration_id}, ${o.active ? 'active' : 'not active'})`).join('; ')}.` : '',
    `Checked ${today}; ${r.source_url}`,
  ];
  return {
    answer: parts.filter(Boolean).join(' '),
    brief: `${verdict}: ${r.legal_name}`.slice(0, 80),
    legal_name: r.legal_name,
    registration_id: r.registration_id,
    id_kind: r.id_kind,
    active: r.active,
    status: r.status,
    jurisdiction: r.jurisdiction,
    registered_address: r.registered_address,
    incorporated: r.incorporated,
    registered_as: r.registered_as ?? null,
    matched_by: l.matched_by,
    name_given: l.name_given,
    other_matches: l.other_matches,
    ...(l.jurisdiction_note ? { jurisdiction_note: l.jurisdiction_note } : {}),
    source: r.source,
    source_url: r.source_url,
    checked_on: today,
  };
}

// ---------------------------------------------------------------- vendor verify

export type VendorNameMatch = NameMatch | 'partial' | 'not_disclosed' | 'not_checked';

export interface VendorAnswer {
  answer: string;
  brief: string;
  vendor: string;
  vat_number: string;
  valid: boolean;
  registered_name: string | null;
  registered_address: string | null;
  name_match: VendorNameMatch;
  country: string;
  source: string;
  source_url: string;
  checked_at: string;
}

export async function verifyVendor(vendorRaw: unknown, vatRaw: unknown): Promise<VendorAnswer> {
  const vendor = typeof vendorRaw === 'string' ? vendorRaw.replace(/\s+/g, ' ').trim() : '';
  const vat = typeof vatRaw === 'string' ? vatRaw.trim() : '';
  if (!vat) throw new LookupInputError('vat_number is required, with its two-letter country prefix');
  if (Buffer.byteLength(vat) > 40 || Buffer.byteLength(vendor) > MAX_INPUT_BYTES) throw new LookupInputError('vendor or vat_number is too long');
  const r = await checkVat(vat, vendor);
  let name_match: VendorNameMatch = 'not_checked';
  if (r.valid && vendor) {
    if (!r.registered_name) name_match = 'not_disclosed';
    else {
      const m = compareNames(vendor, r.registered_name);
      name_match = m !== 'different' ? m : wordsContain(vendor, r.registered_name) || wordsContain(r.registered_name, vendor) ? 'partial' : 'different';
    }
  }
  const day = r.checked_at.slice(0, 10);
  const who = r.registered_name ? ` registered to ${r.registered_name}${r.registered_address ? `, ${r.registered_address}` : ''}` : '';
  const nameNote: Record<VendorNameMatch, string> = {
    exact: ` The registered name matches the vendor given.`,
    same_name_other_form: ` The registered name matches the vendor given (legal form written differently).`,
    partial: ` The registered name only partly matches "${vendor}": confirm it is the same entity.`,
    different: ` Warning: this number is registered to ${r.registered_name}, not to "${vendor}" as given. Do not pay against it until the vendor explains.`,
    not_disclosed: ` The ${r.country} authority does not disclose the registered name through VIES, so the name "${vendor}" could not be compared.`,
    not_checked: '',
  };
  const inferred = r.country_inferred ? ` The number was given without its country prefix; its format places it in ${r.country}.` : '';
  const answer = r.valid
    ? `Valid: ${r.vat_number} is a valid VAT registration${who} (${r.source}, checked ${day}).${nameNote[name_match]}${inferred}`
    : `Not valid: ${r.vat_number} is not a valid VAT registration according to ${r.source}, checked ${day}.${vendor ? ` It cannot be used to verify ${vendor}.` : ''}${inferred}`;
  return {
    answer,
    brief: (r.valid ? (name_match === 'different' ? `Valid, but registered to ${r.registered_name}` : `Valid VAT: ${r.vat_number}`) : `Not valid: ${r.vat_number}`).slice(0, 80),
    vendor,
    vat_number: r.vat_number,
    valid: r.valid,
    registered_name: r.registered_name,
    registered_address: r.registered_address,
    name_match,
    country: r.country,
    source: r.source,
    source_url: r.source_url,
    checked_at: r.checked_at,
  };
}

