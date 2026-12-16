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

const blank = (s: unknown) => (typeof s === 'string' && s.trim() && s.trim() !== '---' ? s.replace(/\s*\n\s*/g, ', ').replace(/\s+/g, ' ').trim() : null);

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

export async function checkVat(raw: string): Promise<VatResult> {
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
