/**
 * Live test of the registry miner against the real registers (network needed).
 *
 *   npx tsx src/scripts/test-registry.ts
 *
 * Each case names a company or VAT number whose register status is known and
 * stable: live companies, a bankrupt one, a ceased one, a VAT number given
 * under the wrong vendor name, an invalid number and an unsupported prefix.
 */
import { buildRegistryMiner } from '../registry/miner.js';
import { splitCompany } from '../registry/lookup.js';
import { compareNames, parseJurisdiction } from '../registry/names.js';

let failed = 0;
const ok = (cond: boolean, label: string, detail = '') => {
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? `  -> ${detail}` : ''}`);
};

// ---- offline units
ok(compareNames('Siemens AG', 'Siemens Aktiengesellschaft') === 'exact', 'AG = Aktiengesellschaft');
ok(compareNames('Siemens Energy AG', 'Siemens Aktiengesellschaft') === 'different', 'Siemens Energy is not Siemens');
ok(compareNames('Skoda Auto', 'Škoda Auto a.s.') === 'same_name_other_form', 'accents and legal form ignored');
ok(parseJurisdiction('Delaware')?.sub === 'US-DE', 'Delaware -> US-DE');
ok(parseJurisdiction('UK')?.country === 'GB', 'UK -> GB');
ok(parseJurisdiction('Czech Republic')?.country === 'CZ', 'Czech Republic -> CZ');
ok(parseJurisdiction('Narnia') === null, 'unknown jurisdiction refused');
ok(splitCompany('Siemens AG (HRB 6684)').id === 'HRB 6684', 'identifier in brackets split');
ok(splitCompany('923 609 016').id === '923 609 016', 'bare identifier');

// ---- live
const app = buildRegistryMiner({ logger: false });
async function get(path: string, q: Record<string, string>) {
  const res = await app.inject({ method: 'GET', url: `${path}?${new URLSearchParams(q)}` });
  return { status: res.statusCode, body: res.json() as Record<string, any> };
}

type C = { label: string; path: string; q: Record<string, string>; check: (r: { status: number; body: Record<string, any> }) => boolean };
const cases: C[] = [
  { label: 'NO Equinor ASA active', path: '/company', q: { company: 'Equinor ASA', jurisdiction: 'Norway' }, check: (r) => r.body.active === true && r.body.registration_id === '923609016' },
  { label: 'NO bankrupt company inactive', path: '/company', q: { company: '919790369', jurisdiction: 'NO' }, check: (r) => r.body.active === false && /bankrupt/.test(r.body.status) },
  { label: 'FR Peugeot SA ceased', path: '/company', q: { company: '552100554', jurisdiction: 'France' }, check: (r) => r.body.active === false && r.body.legal_name === 'PEUGEOT SA' },
  { label: 'FR Schaeffler France active', path: '/company', q: { company: 'Schaeffler France', jurisdiction: 'FR' }, check: (r) => r.body.active === true },
  { label: 'CZ Skoda Auto active', path: '/company', q: { company: 'Škoda Auto a.s.', jurisdiction: 'Czech Republic' }, check: (r) => r.body.active === true && r.body.registration_id === '00177041' },
  { label: 'FI Nokia Oyj active', path: '/company', q: { company: 'Nokia Oyj', jurisdiction: 'Finland' }, check: (r) => r.body.active === true && r.body.registration_id === '0112038-9' },
  { label: 'FI Primera Holidays bankrupt', path: '/company', q: { company: '0211270-0', jurisdiction: 'Finland' }, check: (r) => r.body.active === false },
  { label: 'DE Siemens AG via GLEIF', path: '/company', q: { company: 'Siemens AG', jurisdiction: 'Germany' }, check: (r) => r.body.active === true && r.body.registration_id === 'W38RGI023J3WT1HWRP32' },
  { label: 'DE HRB 6684 + name picks Siemens', path: '/company', q: { company: 'Siemens AG (HRB 6684)', jurisdiction: 'DE' }, check: (r) => r.body.registration_id === 'W38RGI023J3WT1HWRP32' },
  { label: 'SE Aktiebolaget SKF', path: '/company', q: { company: 'Aktiebolaget SKF', jurisdiction: 'Sweden' }, check: (r) => r.body.active === true && r.body.registered_as === '556007-3495' },
  { label: 'LEI directly', path: '/company', q: { company: '549300B6HWYEE57O8J84', jurisdiction: '' }, check: (r) => r.body.legal_name === 'Aktiebolaget SKF' },
  { label: 'GB Tesco PLC', path: '/company', q: { company: 'Tesco PLC', jurisdiction: 'United Kingdom' }, check: (r) => r.body.active === true && r.body.registration_id === '00445790' },
  // The four company questions Telegraph's validator asked registration 6389 on 17 Dec 2026.
  { label: 'GB 03877937 dissolved (Companies House)', path: '/company', q: { company: '03877937', jurisdiction: 'GB' }, check: (r) => r.body.active === false && /Dissolved/.test(r.body.status) },
  { label: 'CH Ecogrow SA deleted (Zefix, name en liquidation)', path: '/company', q: { company: 'Ecogrow SA', jurisdiction: 'Switzerland' }, check: (r) => r.body.active === false && r.body.registration_id === 'CHE-173.589.960' },
  { label: 'CH Nestle S.A. active (no accent: GLEIF fallback)', path: '/company', q: { company: 'Nestle S.A.', jurisdiction: 'Switzerland' }, check: (r) => r.body.active === true },
  { label: 'FR Sanofi active', path: '/company', q: { company: 'Sanofi', jurisdiction: 'FR' }, check: (r) => r.body.active === true && r.body.registration_id === '395030844' },
  { label: 'CH UID CHE-105.909.036 (Zefix)', path: '/company', q: { company: 'CHE-105.909.036', jurisdiction: 'CH' }, check: (r) => r.body.active === true && /Nestl/.test(r.body.legal_name) },
  { label: 'CH Credit Suisse Group AG deleted 2023', path: '/company', q: { company: 'Credit Suisse Group AG', jurisdiction: 'CH' }, check: (r) => r.body.active === false },
  { label: 'GB Thomas Cook Group plc in liquidation', path: '/company', q: { company: 'Thomas Cook Group plc', jurisdiction: 'GB' }, check: (r) => r.body.active === false && /Liquidation/.test(r.body.status) },
  { label: 'unknown company 404', path: '/company', q: { company: 'Zzqx Nonexistent Holdings', jurisdiction: 'Germany' }, check: (r) => r.status === 404 && r.body.active === undefined },
  { label: 'bad jurisdiction 400', path: '/company', q: { company: 'Acme', jurisdiction: 'Narnia' }, check: (r) => r.status === 400 },
  { label: 'VAT IE Google valid, name matches', path: '/vendor', q: { vendor: 'Google Ireland Limited', vat_number: 'IE6388047V' }, check: (r) => r.body.valid === true && r.body.name_match === 'exact' },
  { label: 'VAT FR valid with spaces', path: '/vendor', q: { vendor: 'Sodimas', vat_number: 'FR 40 303 265 045' }, check: (r) => r.body.valid === true && r.body.name_match !== 'different' },
  { label: 'VAT valid but other vendor', path: '/vendor', q: { vendor: 'Acme Bearings GmbH', vat_number: 'IE6388047V' }, check: (r) => r.body.valid === true && r.body.name_match === 'different' && /Warning/.test(r.body.answer) },
  { label: 'VAT DE invalid', path: '/vendor', q: { vendor: 'Nobody GmbH', vat_number: 'DE123456789' }, check: (r) => r.body.valid === false },
  { label: 'VAT NO Equinor MVA', path: '/vendor', q: { vendor: 'Equinor ASA', vat_number: 'NO923609016MVA' }, check: (r) => r.body.valid === true && r.body.name_match === 'exact' },
  { label: 'VAT GB unsupported 422', path: '/vendor', q: { vendor: 'Tesco', vat_number: 'GB220430231' }, check: (r) => r.status === 422 },
  { label: 'VAT no prefix 400', path: '/vendor', q: { vendor: 'X', vat_number: '123456789' }, check: (r) => r.status === 400 },
];

for (const c of cases) {
  try {
    const r = await get(c.path, c.q);
    if (r.status === 502 && /MS_MAX_CONCURRENT_REQ|MS_UNAVAILABLE|SERVICE_UNAVAILABLE|TIMEOUT/.test(String(r.body.message))) {
      console.log(`SKIP  ${c.label}  -> the member state's VAT database was busy or down (reported as 502, as it should be)`);
      continue;
    }
    ok(c.check(r), c.label, `${r.status} ${String(r.body.answer).slice(0, 170)}`);
  } catch (err) {
    ok(false, c.label, String(err));
  }
}
await app.close();
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
