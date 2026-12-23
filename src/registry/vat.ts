/**
 * VAT number validation against the issuing authority.
 *
 * EU member states and Northern Ireland (XI): the European Commission's VIES
 * service, which asks the member state's own VAT database at request time.
 * Norway (NO…MVA): the Brønnøysund VAT register flag on the organisation.
 * VIES reports a member state that is down or busy as an error, never as an
 * invalid number, and we pass that on as an error: "the register could not be
 * asked" is never answered as "not valid".
 */
import { brregVat, UpstreamError } from './sources.js';

const VIES = 'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number';
const UA = 'truvian-registry-miner/1.0 (+https://truvian.xyz)';

/** VIES country prefixes: the EU 27 (Greece is EL) and Northern Ireland. */
export const VIES_PREFIXES = new Set([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'ES', 'FI', 'FR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'XI',
]);

export class VatInputError extends Error {}
export class VatUnsupportedError extends Error {}

export interface VatResult {
  vat_number: string;
  country: string;
  valid: boolean;
  registered_name: string | null;
  registered_address: string | null;
  source: string;
  source_url: string;
  checked_at: string;
}

/** "fr 40-303 265 045" -> { country: "FR", number: "40303265045" }. Greece's GR becomes EL. */
export function parseVat(raw: string): { country: string; number: string } {
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = /^([A-Z]{2})([0-9A-Z]{2,14})$/.exec(s);
  if (!m) throw new VatInputError('vat_number must start with its two-letter country prefix, e.g. DE129273398, FR40303265045 or NO923609016MVA');
  let country = m[1]!;
  let number = m[2]!;
  if (country === 'GR') country = 'EL';
  if (country === 'NO') number = number.replace(/MVA$/, '');
  return { country, number };
}

/**
 * A VIES text field on one line. VIES ends each address line with a newline, the last one
 * included, so trim before joining: only the breaks between lines become ", " (a comma a line
 * already ends with is not doubled).
 */
export const blank = (s: unknown): string | null => {
  if (typeof s !== 'string') return null;
  const t = s.trim();
  if (!t || t === '---') return null;
  return t.replace(/\s*,?\s*\n\s*/g, ', ').replace(/\s+/g, ' ').trim();
};

async function vies(country: string, number: string): Promise<VatResult> {
  let lastErr = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(VIES, {
        method: 'POST',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ countryCode: country, vatNumber: number }),
        signal: AbortSignal.timeout(25_000),
      });
      const body = (await res.json().catch(() => null)) as any;
      if (res.ok && body && typeof body.valid === 'boolean') {
        return {
          vat_number: `${country}${number}`,
          country,
          valid: body.valid,
          registered_name: body.valid ? blank(body.name) : null,
          registered_address: body.valid ? blank(body.address) : null,
          source: `EU VIES (${country} VAT database via the European Commission)`,
          source_url: 'https://ec.europa.eu/taxation_customs/vies/',
          checked_at: String(body.requestDate ?? new Date().toISOString()),
        };
      }
      const code = body?.errorWrappers?.[0]?.error ?? `HTTP ${res.status}`;
      if (code === 'INVALID_INPUT') throw new VatInputError(`VIES refused ${country}${number} as malformed`);
      lastErr = code;
    } catch (err) {
      if (err instanceof VatInputError) throw err;
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw new UpstreamError(`VIES could not check ${country}${number} right now (${lastErr}); the ${country} VAT database may be unavailable`);
}

/**
 * National VAT formats without the country prefix, for numbers given bare ("B16371072" is a Spanish CIF).
 * Several countries share the plain-digit formats, so a bare number of digits is only placed when the
 * vendor's legal form narrows it (NATIONAL_HINTS) to a few countries.
 */
const NATIONAL: Array<[string, RegExp]> = [
  ['AT', /^U\d{8}$/],
  ['ES', /^(?:[A-HJNP-SUVW]\d{7}[0-9A-J]|\d{8}[A-Z]|[KLMXYZ]\d{7}[A-Z])$/],
  ['NL', /^\d{9}B\d{2}$/],
  ['IE', /^(?:\d{7}[A-W][A-I]?|\d[A-Z+*]\d{5}[A-W])$/],
  ['CY', /^\d{8}[A-Z]$/],
  ['FR', /^[0-9A-HJ-NP-Z]{2}\d{9}$/],
  ['BE', /^[01]\d{9}$/],
  ['IT', /^\d{11}$/], ['HR', /^\d{11}$/], ['LV', /^\d{11}$/],
  ['DE', /^\d{9}$/], ['PT', /^\d{9}$/], ['EL', /^\d{9}$/], ['EE', /^\d{9}$/], ['LT', /^(?:\d{9}|\d{12})$/], ['BG', /^\d{9,10}$/],
  ['DK', /^\d{8}$/], ['FI', /^\d{8}$/], ['LU', /^\d{8}$/], ['HU', /^\d{8}$/], ['SI', /^\d{8}$/], ['MT', /^\d{8}$/], ['CZ', /^\d{8,10}$/],
  ['PL', /^\d{10}$/], ['SK', /^\d{10}$/], ['RO', /^\d{2,10}$/], ['SE', /^\d{12}$/],
];
/** Legal forms that point to countries, to narrow a bare number. */
const NATIONAL_HINTS: Array<[RegExp, string[]]> = [
  [/\bS\.?\s?L\.?(?:U\.?|N\.?E\.?)?$|\bS\.?\s?A\.?U\.?$|\bS\.?\s?COOP\b|\bSOCIEDAD\b/i, ['ES']],
  [/\bGMBH\b|\bAG$|\bKG\b|\bE\.\s?K\.?$|\bUG\b/i, ['DE', 'AT']],
  [/\bB\.?\s?V\.?$|\bN\.?\s?V\.?$/i, ['NL', 'BE']],
  [/\bS\.?\s?R\.?\s?L\.?$|\bS\.?\s?P\.?\s?A\.?$/i, ['IT', 'RO']],
  [/\bSARL\b|\bSAS\b|\bEURL\b|\bSASU\b/i, ['FR', 'LU']],
  [/\bSP\.?\s?Z\s?O\.?\s?O\.?/i, ['PL']],
  [/\bAPS$|\bA\/S$|\bI\/S$/i, ['DK']],
  [/\bOYJ?$/i, ['FI']],
  [/\bAB$/i, ['SE']],
  [/\bLDA\.?$|\bUNIPESSOAL\b/i, ['PT']],
  [/\bS\.?\s?R\.?\s?O\.?$|\bA\.?\s?S\.?$/i, ['CZ', 'SK']],
  [/\bKFT\.?$|\bZRT\.?$|\bNYRT\.?$/i, ['HU']],
  [/\bD\.?\s?O\.?\s?O\.?$/i, ['SI', 'HR']],
  [/\bOÜ$|\bOU$/i, ['EE']],
  [/\bUAB$/i, ['LT']],
  [/\bSIA$/i, ['LV']],
  [/\bEOOD$|\bOOD$|\bEAD$/i, ['BG']],
  [/\bLTD\.?$|\bLIMITED$|\bDAC$/i, ['IE', 'CY', 'MT']],
];
const MAX_GUESSES = 3;

/** The countries a VAT number given without its prefix can belong to, most likely first; empty when it cannot be placed. */
export function bareVatCountries(number: string, vendor = ''): string[] {
  const fits = NATIONAL.filter(([, re]) => re.test(number)).map(([c]) => c);
  if (fits.length <= MAX_GUESSES) return fits;
  const hinted = NATIONAL_HINTS.find(([re]) => re.test(vendor.trim()))?.[1] ?? [];
  const narrowed = fits.filter((c) => hinted.includes(c));
  return narrowed.length && narrowed.length <= MAX_GUESSES ? narrowed : [];
}

export async function checkVat(raw: string, vendor = ''): Promise<VatResult & { country_inferred?: boolean }> {
  const bare = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const prefixed = /^([A-Z]{2})[0-9A-Z]{2,14}$/.exec(bare);
  if (!prefixed || !(VIES_PREFIXES.has(prefixed[1]!) || ['GR', 'NO', 'GB'].includes(prefixed[1]!))) {
    // No country prefix: placed by its national format (and the vendor's legal form), then checked with each
    // country's authority in turn. A number valid in one of them is that registration; none valid is "not valid"
    // in the most likely country, and the answer says the country was inferred.
    const countries = bareVatCountries(bare, vendor);
    if (countries.length) {
      // Each country's answer: a result, a malformed refusal (null), or an unreachable database (the error).
      const outcomes: Array<VatResult | null | Error> = [];
      for (const c of countries) {
        try {
          const r = await vies(c, bare);
          if (r.valid) return { ...r, country_inferred: true };
          outcomes.push(r);
        } catch (err) {
          outcomes.push(err instanceof VatInputError ? null : err instanceof Error ? err : new Error(String(err)));
        }
      }
      // "Not valid" only when the most likely country that could be read says so; an unreachable one first is an error.
      const first = outcomes.find((o) => o !== null);
      if (first instanceof Error) throw first;
      if (first) return { ...first, country_inferred: true };
    }
  }
  const { country, number } = parseVat(raw);
  if (VIES_PREFIXES.has(country)) return vies(country, number);
  if (country === 'NO') {
    if (!/^\d{9}$/.test(number)) throw new VatInputError('a Norwegian VAT number is NO + the 9-digit organisation number + MVA');
    const r = await brregVat(number);
    return {
      vat_number: `NO${number}MVA`,
      country: 'NO',
      valid: r.vat,
      registered_name: r.vat ? r.record?.legal_name ?? null : null,
      registered_address: r.vat ? r.record?.registered_address ?? null : null,
      source: 'Brønnøysund Register Centre (Merverdiavgiftsregisteret flag)',
      source_url: `https://data.brreg.no/enhetsregisteret/oppslag/enheter/${number}`,
      checked_at: new Date().toISOString(),
    };
  }
  if (country === 'GB') throw new VatUnsupportedError('UK (GB) VAT numbers are checked by HMRC, whose API needs an authorised application; only Northern Ireland (XI) numbers are in VIES');
  throw new VatUnsupportedError(`VAT numbers with the prefix ${country} are not covered: this miner checks the EU 27 and Northern Ireland through VIES, and Norway through Brønnøysund`);
}
