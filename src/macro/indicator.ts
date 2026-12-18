/**
 * Macroeconomic indicators from the World Bank's World Development
 * Indicators API, the series named by the intent:
 *
 *   unemployment rate   SL.UEM.TOTL.ZS     % of total labour force, modeled ILO estimate
 *   inflation           FP.CPI.TOTL.ZG     consumer prices, annual %
 *   GDP growth          NY.GDP.MKTP.KD.ZG  annual %, constant prices
 *
 * The country can be a name in common usage ("South Korea", "UK", "Turkey",
 * "Ivory Coast"), the World Bank's own name, an ISO 3166 alpha-2 or alpha-3
 * code, or a World Bank aggregate ("World", "Euro area", "European Union",
 * "Sub-Saharan Africa"). With no year, the latest year that has a value is
 * used and named. The value is the World Bank's number as published, unrounded.
 * For unemployment, the national estimate (SL.UEM.TOTL.NE.ZS) is added when
 * it differs, since modeled and national figures are often confused.
 */

const WB = 'https://api.worldbank.org/v2';
const UA = 'truvian-macro/1.0 (+https://truvian.xyz)';

export class MacroInputError extends Error {}
export class MacroNotFoundError extends Error {}
export class MacroUpstreamError extends Error {}

const INDICATORS: Record<string, { code: string; name: string; unit: string }> = {
  unemployment: { code: 'SL.UEM.TOTL.ZS', name: 'Unemployment, total (% of total labor force) (modeled ILO estimate)', unit: '% of total labour force' },
  inflation: { code: 'FP.CPI.TOTL.ZG', name: 'Inflation, consumer prices (annual %)', unit: '% per year' },
  gdp_growth: { code: 'NY.GDP.MKTP.KD.ZG', name: 'GDP growth (annual %)', unit: '% per year' },
};

export function indicatorKey(raw: string): keyof typeof INDICATORS {
  const s = raw.toLowerCase();
  if (!s.trim() || /unemploy|jobless|sl\.uem/.test(s)) return 'unemployment';
  if (/inflation|cpi|consumer price|fp\.cpi/.test(s)) return 'inflation';
  if (/gdp.*growth|growth.*gdp|ny\.gdp\.mktp\.kd\.zg/.test(s)) return 'gdp_growth';
  throw new MacroInputError(`indicator "${raw.slice(0, 60)}" is not served: use "unemployment rate" (also inflation, GDP growth)`);
}

async function getJsonOnce(url: string, timeoutMs: number): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new MacroUpstreamError(`the World Bank API answered HTTP ${res.status}`);
  return res.json();
}

/** The World Bank API sometimes hangs on a request it answers at once when repeated: one retry. */
async function getJson(url: string): Promise<any> {
  try { return await getJsonOnce(url, 12_000); }
  catch {
    try { return await getJsonOnce(url, 15_000); }
    catch (err) { throw new MacroUpstreamError(`the World Bank API did not answer: ${err instanceof Error ? err.message : String(err)}`); }
  }
}

const norm = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|of)\b/g, ' ').replace(/\s+/g, ' ').trim();

const ALIASES: Record<string, string> = {
  us: 'USA', usa: 'USA', 'united states america': 'USA', america: 'USA', uk: 'GBR', britain: 'GBR', 'great britain': 'GBR', england: 'GBR',
  'south korea': 'KOR', korea: 'KOR', 'republic korea': 'KOR', 'north korea': 'PRK', russia: 'RUS', iran: 'IRN', egypt: 'EGY', venezuela: 'VEN',
  vietnam: 'VNM', turkey: 'TUR', 'czech republic': 'CZE', slovakia: 'SVK', syria: 'SYR', laos: 'LAO', 'hong kong': 'HKG', macau: 'MAC', macao: 'MAC',
  kyrgyzstan: 'KGZ', yemen: 'YEM', gambia: 'GMB', bahamas: 'BHS', 'dr congo': 'COD', 'democratic republic congo': 'COD', 'congo kinshasa': 'COD',
  'republic congo': 'COG', 'congo brazzaville': 'COG', 'ivory coast': 'CIV', 'cote d ivoire': 'CIV', 'cape verde': 'CPV', swaziland: 'SWZ',
  burma: 'MMR', 'east timor': 'TLS', 'st lucia': 'LCA', 'saint lucia': 'LCA', micronesia: 'FSM', brunei: 'BRN', taiwan: 'TWN',
  'euro area': 'EMU', eurozone: 'EMU', 'euro zone': 'EMU', eu: 'EUU', 'european union': 'EUU', world: 'WLD', global: 'WLD', oecd: 'OED',
  'sub saharan africa': 'SSF', 'latin america': 'LCN', 'east asia': 'EAS', 'south asia': 'SAS', 'middle east': 'MEA',
};

let countries: { at: number; byKey: Map<string, { id: string; name: string; aggregate: boolean }> } | null = null;
async function countryTable() {
  if (countries && Date.now() - countries.at < 24 * 3600_000) return countries.byKey;
  const d = await getJson(`${WB}/country?format=json&per_page=400`);
  const byKey = new Map<string, { id: string; name: string; aggregate: boolean }>();
  for (const c of d?.[1] ?? []) {
    const rec = { id: String(c.id), name: String(c.name), aggregate: String(c.region?.value ?? '').trim() === 'Aggregates' };
    byKey.set(norm(c.name), rec);
    byKey.set(norm(c.id), rec);
    if (c.iso2Code) byKey.set(norm(c.iso2Code), rec);
    // "Korea, Rep." -> "korea rep"; also index "Egypt, Arab Rep." as "egypt arab rep"; covered by norm.
  }
  countries = { at: Date.now(), byKey };
  return byKey;
}

export async function resolveCountry(raw: string) {
  const k = norm(raw);
  if (!k) throw new MacroInputError('country is required');
  const t = await countryTable();
  const hit = t.get(k) ?? (ALIASES[k] ? t.get(norm(ALIASES[k]!)) : undefined) ?? [...t.values()].find((c) => norm(c.name).split(' ')[0] === k && !c.aggregate);
  if (!hit) throw new MacroNotFoundError(`"${raw.slice(0, 60)}" is not a country or region the World Bank publishes`);
  return hit;
}

/** Whole series per country and indicator, cached; the last good copy is kept a week for outages. */
const SERIES_TTL = 12 * 3600_000;
const SERIES_KEEP = 7 * 86400_000;
const seriesCache = new Map<string, { at: number; rows: Array<{ year: number; value: number | null }>; updated: string | null }>();

async function wholeSeries(iso3: string, code: string) {
  const key = `${iso3}|${code}`;
  const hit = seriesCache.get(key);
  if (hit && Date.now() - hit.at < SERIES_TTL) return hit;
  try {
    const d = await getJson(`${WB}/country/${iso3}/indicator/${code}?format=json&per_page=200`);
    if (d?.[0]?.message) throw new MacroNotFoundError(String(d[0].message?.[0]?.value ?? 'not available'));
    const rows: Array<{ year: number; value: number | null }> = (d?.[1] ?? []).map((r: any) => ({ year: Number(r.date), value: r.value == null ? null : Number(r.value) }));
    const entry = { at: Date.now(), rows, updated: d?.[0]?.lastupdated ?? null };
    seriesCache.set(key, entry);
    return entry;
  } catch (err) {
    if (hit && Date.now() - hit.at < SERIES_KEEP && err instanceof MacroUpstreamError) return hit;
    throw err;
  }
}

async function series(iso3: string, code: string, year: number | null) {
  const s = await wholeSeries(iso3, code);
  const row = year ? s.rows.find((r) => r.year === year) : s.rows.filter((r) => r.value != null).sort((a, b) => b.year - a.year)[0];
  return { value: row?.value ?? null, year: row?.year ?? year, updated: s.updated };
}

export async function macroIndicator(indicatorRaw: string, countryRaw: string, yearRaw: unknown) {
  const key = indicatorKey(indicatorRaw);
  const ind = INDICATORS[key]!;
  let year: number | null = null;
  if (yearRaw != null && String(yearRaw).trim() !== '') {
    year = Number(String(yearRaw).trim());
    if (!Number.isInteger(year) || year < 1960 || year > 2100) throw new MacroInputError(`year "${String(yearRaw).slice(0, 10)}" is not a year between 1960 and 2100`);
  }
  const c = await resolveCountry(countryRaw);
  const main = await series(c.id, ind.code, year);
  const latest = main.value == null && year ? await series(c.id, ind.code, null).catch(() => null) : null;
  const national = key === 'unemployment' && main.year ? await series(c.id, 'SL.UEM.TOTL.NE.ZS', main.year).catch(() => null) : null;
  const url = `https://data.worldbank.org/indicator/${ind.code}?locations=${c.id}`;

  let answer: string;
  if (main.value == null) {
    answer = `The World Bank has no ${ind.name} value for ${c.name} (${c.id}) in ${year}.${latest?.value != null ? ` The latest published value is ${latest.value}% for ${latest.year}.` : ''} Source: World Bank WDI ${ind.code}, updated ${main.updated ?? 'unknown'}.`;
  } else {
    const nat = national?.value != null && Math.abs(national.value - main.value) >= 0.05 ? ` The national estimate (SL.UEM.TOTL.NE.ZS) for ${main.year} is ${national.value}%, from the country's own survey; the modeled ILO estimate above is the comparable series.` : '';
    answer = `${c.name} (${c.id}): ${main.value}% in ${main.year} (${ind.name}, World Bank indicator ${ind.code}${year ? '' : ', latest year with a value'}). Source: World Bank World Development Indicators, updated ${main.updated ?? 'unknown'}.${nat}`;
  }
  return {
    answer,
    brief: main.value == null ? `No ${key.replace('_', ' ')} value for ${c.name} in ${year}`.slice(0, 80) : `${c.name} ${key.replace('_', ' ')} ${main.year}: ${main.value}%`.slice(0, 80),
    rate_pct: main.value,
    indicator: ind.code,
    indicator_name: ind.name,
    unit: ind.unit,
    country: c.id,
    country_name: c.name,
    year: main.year,
    national_estimate_pct: national?.value ?? null,
    latest_available: latest ? { year: latest.year, value: latest.value } : null,
    source: 'World Bank, World Development Indicators',
    source_updated: main.updated,
    source_url: url,
  };
}
