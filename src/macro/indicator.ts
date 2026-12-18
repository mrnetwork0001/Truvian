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

type Source = 'wb' | 'fred' | 'treasury';
const INDICATORS: Record<string, { code: string; name: string; unit: string; src: Source }> = {
  unemployment: { code: 'SL.UEM.TOTL.ZS', name: 'Unemployment, total (% of total labor force) (modeled ILO estimate)', unit: '% of total labour force', src: 'wb' },
  inflation: { code: 'FP.CPI.TOTL.ZG', name: 'Inflation, consumer prices (annual %)', unit: '% per year', src: 'wb' },
  gdp_growth: { code: 'NY.GDP.MKTP.KD.ZG', name: 'GDP growth (annual %)', unit: '% per year', src: 'wb' },
  exports_share: { code: 'NE.EXP.GNFS.ZS', name: 'Exports of goods and services (% of GDP)', unit: '% of GDP', src: 'wb' },
  gov_debt: { code: 'GC.DOD.TOTL.GD.ZS', name: 'Central government debt, total (% of GDP)', unit: '% of GDP', src: 'wb' },
  fed_funds: { code: 'FEDFUNDS', name: 'Federal Funds Effective Rate (monthly, annual average)', unit: '% per year', src: 'fred' },
  public_debt: { code: 'debt_to_penny', name: 'Total Public Debt Outstanding', unit: 'US dollars', src: 'treasury' },
};

export function indicatorKey(raw: string): keyof typeof INDICATORS {
  const s = raw.toLowerCase();
  if (!s.trim() || /unemploy|jobless|sl\.uem/.test(s)) return 'unemployment';
  if (/federal funds|fed funds|policy rate/.test(s)) return 'fed_funds';
  if (/public debt|national debt|debt outstanding|total debt/.test(s)) return 'public_debt';
  if (/government debt|gross debt|debt.*(% of gdp|to gdp|as a share)/.test(s)) return 'gov_debt';
  if (/export/.test(s)) return 'exports_share';
  if (/inflation|cpi|consumer price|fp\.cpi/.test(s)) return 'inflation';
  if (/gdp.*growth|growth.*gdp|ny\.gdp\.mktp\.kd\.zg/.test(s)) return 'gdp_growth';
  throw new MacroInputError(`indicator "${raw.slice(0, 60)}" is not served: use "unemployment rate" (also inflation, GDP growth, exports share of GDP, government debt, US federal funds rate, US total public debt)`);
}

async function getText(url: string): Promise<string> {
  const once = async (ms: number) => {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(ms) });
    if (!res.ok) throw new MacroUpstreamError(`the upstream API answered HTTP ${res.status}`);
    return res.text();
  };
  try { return await once(25_000); } catch { try { return await once(25_000); } catch (err) { throw new MacroUpstreamError(`the upstream API did not answer: ${err instanceof Error ? err.message : String(err)}`); } }
}

/** Federal Funds Effective Rate (FRED FEDFUNDS, monthly): the mean of the months a year has; latest year without a year. */
async function fredSeries(code: string, year: number | null) {
  const from = year ? `${year}-01-01` : '2020-01-01';
  const csv = await getText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${code}&cosd=${from}`);
  const rows = csv.trim().split(/\r?\n/).slice(1).map((l) => l.split(',')).filter((c) => c.length >= 2 && c[1] !== '.' && c[1] !== '').map((c) => ({ month: c[0]!.slice(0, 7), value: Number(c[1]) }));
  const useYear = year ?? (rows.length ? Number(rows[rows.length - 1]!.month.slice(0, 4)) : null);
  const inYear = rows.filter((r) => r.month.startsWith(`${useYear}-`));
  if (!inYear.length) return { value: null as number | null, year: useYear, n: 0, latest: rows[rows.length - 1] ?? null };
  const mean = inYear.reduce((a, r) => a + r.value, 0) / inYear.length;
  return { value: mean, year: useYear, n: inYear.length, latest: inYear[inYear.length - 1]! };
}

/** US Treasury Total Public Debt Outstanding: the value at the fiscal year end (30 September), or the latest record. */
async function treasuryDebt(year: number | null) {
  const fields = 'record_date,tot_pub_debt_out_amt';
  const url = year
    ? `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?filter=record_date:lte:${year}-09-30&sort=-record_date&page[size]=1&fields=${fields}`
    : `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?sort=-record_date&page[size]=1&fields=${fields}`;
  const d = JSON.parse(await getText(url));
  const row = d?.data?.[0];
  return row ? { value: Number(row.tot_pub_debt_out_amt), date: String(row.record_date) } : { value: null as number | null, date: null as string | null };
}

async function getJsonOnce(url: string, timeoutMs: number): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new MacroUpstreamError(`the World Bank API answered HTTP ${res.status}`);
  return res.json();
}

/**
 * The World Bank API answers a request in about 0.2 s or not at all: under load some connections hang
 * for over a minute while the next one succeeds. So retry a hung request rather than wait on it:
 * three attempts of 9 s, at most 27 s, inside the 60 s proxy timeout.
 */
async function getJson(url: string): Promise<any> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await getJsonOnce(url, 9_000); } catch (err) { last = err; if (err instanceof MacroUpstreamError && !/did not answer|timeout|aborted/i.test(err.message)) throw err; }
  }
  throw new MacroUpstreamError(`the World Bank API did not answer: ${last instanceof Error ? last.message : String(last)}`);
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
  if (ind.src !== 'wb') {
    if (c.id !== 'USA') throw new MacroInputError(`${ind.name} is published for the United States only; "${countryRaw.slice(0, 40)}" (${c.id}) has no ${key.replace('_', ' ')} series here`);
    if (ind.src === 'fred') {
      const f = await fredSeries(ind.code, year);
      if (f.value == null) return { answer: `FRED has no ${ind.name} value for ${f.year}.`, brief: `No ${key} value for ${f.year}`, rate_pct: null, indicator: ind.code, indicator_name: ind.name, unit: ind.unit, country: 'USA', country_name: c.name, year: f.year, national_estimate_pct: null, latest_available: f.latest ? { year: Number(f.latest.month.slice(0, 4)), value: f.latest.value } : null, source: 'FRED, Federal Reserve Bank of St. Louis', source_updated: f.latest?.month ?? null, source_url: `https://fred.stlouisfed.org/series/${ind.code}` };
      const v = Math.round(f.value * 1000) / 1000;
      return {
        answer: `United States: the Federal Funds Effective Rate averaged ${v}% in ${f.year} (mean of the ${f.n} monthly values of FRED series FEDFUNDS for ${f.year}). Source: FRED, Federal Reserve Bank of St. Louis (${ind.code}), latest month in series ${f.latest?.month}.`,
        brief: `US federal funds rate ${f.year}: ${v}%`.slice(0, 80), rate_pct: v, indicator: ind.code, indicator_name: ind.name, unit: ind.unit, country: 'USA', country_name: c.name, year: f.year, months_averaged: f.n, national_estimate_pct: null, latest_available: null, source: 'FRED, Federal Reserve Bank of St. Louis', source_updated: f.latest?.month ?? null, source_url: `https://fred.stlouisfed.org/series/${ind.code}`,
      };
    }
    const t = await treasuryDebt(year);
    if (t.value == null) return { answer: `The US Treasury publishes no Total Public Debt Outstanding record up to ${year}.`, brief: 'No public debt record', rate_pct: null, indicator: ind.code, indicator_name: ind.name, unit: ind.unit, country: 'USA', country_name: c.name, year, national_estimate_pct: null, latest_available: null, source: 'US Department of the Treasury, Fiscal Data', source_updated: null, source_url: 'https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/' };
    const trillions = (t.value / 1e12).toFixed(2);
    return {
      answer: `United States: Total Public Debt Outstanding was $${trillions} trillion ($${Math.round(t.value).toLocaleString('en-US')}) on ${t.date}${year ? ', the last record on or before 30 September ' + year + ', the end of federal fiscal year ' + year : ', the latest record'}. Source: US Department of the Treasury, Fiscal Data, Debt to the Penny.`,
      brief: `US public debt ${t.date}: $${trillions}T`.slice(0, 80), rate_pct: null, value_usd: t.value, indicator: ind.code, indicator_name: ind.name, unit: ind.unit, country: 'USA', country_name: c.name, year: Number(String(t.date).slice(0, 4)), national_estimate_pct: null, latest_available: null, source: 'US Department of the Treasury, Fiscal Data', source_updated: t.date, source_url: 'https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/',
    };
  }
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
