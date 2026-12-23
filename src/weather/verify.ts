/**
 * Weather observation for WEATHER_FORECAST_VERIFY_GENERAL: the weather at a
 * place on a past date, from Open-Meteo's historical weather API (its default
 * "best match" series, which Open-Meteo describes as ECMWF IFS and ERA5: IFS at
 * 9 km from 2017, updated every 6 hours with no delay; ERA5 daily, 5 days
 * behind), with the forecast API's past-days series as fallback for the last
 * few days before the archive catches up. Checked on 23 Dec 2026: the best-match
 * series answers on the IFS 9 km grid cell, and for dates ERA5 already covers it
 * still tracks IFS rather than switching to ERA5. The place is resolved with
 * Open-Meteo's geocoding API; "City, Country" and "City, ST" forms pick the
 * matching place.
 *
 * Scored field: temp_max_c, the recorded daily high in degrees Celsius, with
 * temp_min_c, precipitation_mm and the condition (WMO weather code) alongside.
 */
export class WeatherInputError extends Error {}
export class WeatherNotFoundError extends Error {}
export class WeatherUpstreamError extends Error {}

const UA = 'truvian-weather/1.0 (+https://truvian.xyz)';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const DAILY = 'temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code';
/** The archive's default series, in Open-Meteo's own words ("Best match: ECMWF IFS & ERA5"). */
const ARCHIVE_SOURCE = 'Open-Meteo historical weather API (best-match series: ECMWF IFS and ERA5)';

async function getJson(url: string, what: string): Promise<any> {
  let last: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
      if (res.status === 400) {
        const body = await res.text().catch(() => '');
        throw new WeatherInputError(`${what} rejected the request: ${body.slice(0, 160)}`);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (err instanceof WeatherInputError) throw err;
      last = err;
    }
  }
  throw new WeatherUpstreamError(`${what} did not answer: ${last instanceof Error ? last.message : String(last)}`);
}

const MONTHS: Record<string, number> = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };

function ymd(y: number, m: number, d: number): string {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || y < 1940 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) {
    throw new WeatherInputError(`date is not a valid calendar date`);
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) throw new WeatherInputError('date is not a valid calendar date');
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Accepts 2026-12-15, 2026/12/15, 15 December 2026, December 15, 2026, 15 Dec 2026, yesterday, "3 days ago". */
export function parseDate(raw: string, now = new Date()): string {
  let s = (raw ?? '').trim().toLowerCase();
  if (!s) throw new WeatherInputError('date is required: a past date such as 2026-12-15');
  const rel = s.match(/^(\d+)\s+days?\s+ago$/);
  if (rel) {
    const d = new Date(now.getTime() - Number(rel[1]) * 86_400_000);
    return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  if (s === 'yesterday') {
    const d = new Date(now.getTime() - 86_400_000);
    return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  if (s === 'today') return ymd(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t\s].*)?$/);
  if (m) return ymd(Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    // Ambiguous DD/MM/YYYY vs MM/DD/YYYY: a value over 12 settles it, otherwise day-first.
    const a = Number(m[1]), b = Number(m[2]);
    return a > 12 ? ymd(Number(m[3]), b, a) : ymd(Number(m[3]), a, b);
  }
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})$/);
  if (m && MONTHS[m[2]!]) return ymd(Number(m[3]), MONTHS[m[2]!]!, Number(m[1]));
  m = s.match(/^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);
  if (m && MONTHS[m[1]!]) return ymd(Number(m[3]), MONTHS[m[1]!]!, Number(m[2]));
  throw new WeatherInputError(`date "${raw.slice(0, 40)}" could not be read: use YYYY-MM-DD, e.g. 2026-12-15`);
}

const US_STATES: Record<string, string> = {
  al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california', co: 'colorado', ct: 'connecticut', de: 'delaware', fl: 'florida', ga: 'georgia',
  hi: 'hawaii', id: 'idaho', il: 'illinois', in: 'indiana', ia: 'iowa', ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland', ma: 'massachusetts',
  mi: 'michigan', mn: 'minnesota', ms: 'mississippi', mo: 'missouri', mt: 'montana', ne: 'nebraska', nv: 'nevada', nh: 'new hampshire', nj: 'new jersey', nm: 'new mexico',
  ny: 'new york', nc: 'north carolina', nd: 'north dakota', oh: 'ohio', ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania', ri: 'rhode island', sc: 'south carolina',
  sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah', vt: 'vermont', va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming',
  dc: 'district of columbia',
  ab: 'alberta', bc: 'british columbia', mb: 'manitoba', nb: 'new brunswick', nl: 'newfoundland and labrador', ns: 'nova scotia', nt: 'northwest territories', nu: 'nunavut', on: 'ontario', pe: 'prince edward island', qc: 'quebec', sk: 'saskatchewan', yt: 'yukon',
};

const norm = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

interface GeoHit { name: string; latitude: number; longitude: number; country?: string; country_code?: string; admin1?: string; admin2?: string; admin3?: string; timezone?: string; population?: number }

const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'united states', us: 'united states', 'u s': 'united states', 'u s a': 'united states', america: 'united states',
  uk: 'united kingdom', 'u k': 'united kingdom', britain: 'united kingdom', 'great britain': 'united kingdom', england: 'united kingdom',
  uae: 'united arab emirates', 'u a e': 'united arab emirates', holland: 'netherlands', 'the netherlands': 'netherlands',
};

function hintMatches(c: GeoHit, hint: string): boolean {
  let h = norm(hint);
  if (!h) return true;
  h = COUNTRY_ALIASES[h] ?? h;
  const full = US_STATES[h];
  const candidates = [c.country, c.country_code, c.admin1, c.admin2, c.admin3].filter((x): x is string => !!x).map(norm);
  if (candidates.includes(h)) return true;
  if (full && candidates.some((x) => x === full || x.includes(full))) return true;
  return false;
}

const geoCache = new Map<string, { at: number; value: GeoHit | null }>();

export async function geocode(raw: string): Promise<GeoHit> {
  const input = raw.trim();
  if (!input) throw new WeatherInputError('location is required: a city or place name, e.g. "Lisbon" or "Lisbon, Portugal"');
  if (input.length > 120) throw new WeatherInputError('location is longer than 120 characters');
  const key = input.toLowerCase().replace(/\s+/g, ' ');
  const hit = geoCache.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600_000) {
    if (!hit.value) throw new WeatherNotFoundError(`"${input.slice(0, 60)}" was not found in the Open-Meteo geocoding database`);
    return hit.value;
  }
  // "Lisbon, Portugal", "Portland, OR", "Paris (France)" → name + place hints.
  const cleaned = input.replace(/[()]/g, ',');
  const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
  const name = parts[0] ?? input;
  const hints = parts.slice(1);
  const attempts = [name];
  if (parts.length > 1) attempts.push(input);

  let found: GeoHit | null = null;
  for (const q of attempts) {
    const r = await getJson(`${GEO}?name=${encodeURIComponent(q)}&count=20&language=en&format=json`, 'Open-Meteo geocoding');
    let results: GeoHit[] = Array.isArray(r?.results) ? r.results : [];
    if (!results.length) continue;
    if (hints.length) {
      const hinted = results.filter((c) => hints.every((h) => hintMatches(c, h)));
      if (hinted.length) results = hinted;
    }
    const exact = results.filter((c) => norm(c.name) === norm(name));
    const pool = exact.length ? exact : results;
    pool.sort((a, b) => (b.population ?? 0) - (a.population ?? 0));
    found = pool[0] ?? null;
    if (found) break;
  }
  geoCache.set(key, { at: Date.now(), value: found });
  while (geoCache.size > 2000) geoCache.delete(geoCache.keys().next().value as string);
  if (!found) throw new WeatherNotFoundError(`"${input.slice(0, 60)}" was not found in the Open-Meteo geocoding database`);
  return found;
}

const WMO: Record<number, string> = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'depositing rime fog',
  51: 'light drizzle', 53: 'moderate drizzle', 55: 'dense drizzle', 56: 'light freezing drizzle', 57: 'dense freezing drizzle',
  61: 'slight rain', 63: 'moderate rain', 65: 'heavy rain', 66: 'light freezing rain', 67: 'heavy freezing rain',
  71: 'slight snow fall', 73: 'moderate snow fall', 75: 'heavy snow fall', 77: 'snow grains',
  80: 'slight rain showers', 81: 'moderate rain showers', 82: 'violent rain showers', 85: 'slight snow showers', 86: 'heavy snow showers',
  95: 'thunderstorm', 96: 'thunderstorm with slight hail', 99: 'thunderstorm with heavy hail',
};

interface Daily {
  temp_max: number | null; temp_min: number | null; precip: number | null; code: number | null; timezone: string | null;
  /** Centre of the model grid cell the API answered from (its latitude/longitude), not the requested point. */
  grid_lat: number | null; grid_lon: number | null;
  source: string;
}

function readDaily(r: any, date: string): Daily | null {
  const d = r?.daily;
  const times: string[] = Array.isArray(d?.time) ? d.time : [];
  const i = times.indexOf(date);
  if (i < 0) return null;
  const num = (arr: unknown): number | null => {
    if (!Array.isArray(arr)) return null;
    const v = arr[i];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  return {
    temp_max: num(d.temperature_2m_max),
    temp_min: num(d.temperature_2m_min),
    precip: num(d.precipitation_sum),
    code: num(d.weather_code),
    timezone: typeof r?.timezone === 'string' ? r.timezone : null,
    grid_lat: typeof r?.latitude === 'number' && Number.isFinite(r.latitude) ? r.latitude : null,
    grid_lon: typeof r?.longitude === 'number' && Number.isFinite(r.longitude) ? r.longitude : null,
    source: '',
  };
}

const dailyCache = new Map<string, { at: number; value: Daily | null }>();

async function dailyFor(lat: number, lon: number, date: string): Promise<Daily | null> {
  const key = `${lat.toFixed(4)}|${lon.toFixed(4)}|${date}`;
  const hit = dailyCache.get(key);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.value;
  const qs = `latitude=${lat}&longitude=${lon}&start_date=${date}&end_date=${date}&daily=${DAILY}&timezone=auto`;
  let value = readDaily(await getJson(`${ARCHIVE}?${qs}`, 'Open-Meteo historical weather'), date);
  if (value) value.source = ARCHIVE_SOURCE;
  if (!value || value.temp_max == null) {
    // The archive lags a few days behind; the forecast API carries the last ~3 months of the same daily series.
    const fallback = readDaily(await getJson(`${FORECAST}?${qs}`, 'Open-Meteo forecast'), date);
    if (fallback && fallback.temp_max != null) {
      fallback.source = 'Open-Meteo forecast API (past days, best-match model)';
      value = fallback;
    }
  }
  dailyCache.set(key, { at: Date.now(), value });
  while (dailyCache.size > 5000) dailyCache.delete(dailyCache.keys().next().value as string);
  return value;
}

export interface WeatherResult {
  answer: string;
  brief: string;
  location: string;
  date: string;
  temp_max_c: number | null;
  temp_min_c: number | null;
  precipitation_mm: number | null;
  condition: string | null;
  weather_code: number | null;
  latitude: number;
  longitude: number;
  timezone: string | null;
  country: string | null;
  source: string;
  source_url: string;
}

export async function verifyWeather(rawLocation: string, rawDate: string, now = new Date()): Promise<WeatherResult> {
  const date = parseDate(rawDate, now);
  const today = ymd(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
  if (date > today) throw new WeatherInputError(`date ${date} is in the future; this intent verifies a past date`);
  const place = await geocode(rawLocation);
  const d = await dailyFor(place.latitude, place.longitude, date);
  const locationName = place.country ? `${place.name}, ${place.country}` : place.name;
  const condition = d?.code != null ? (WMO[Math.round(d.code)] ?? `weather code ${d.code}`) : null;
  const round1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
  const temp_max_c = round1(d?.temp_max ?? null);
  const temp_min_c = round1(d?.temp_min ?? null);
  const precipitation_mm = round1(d?.precip ?? null);
  const sourceUrl = `https://archive-api.open-meteo.com/v1/archive?latitude=${place.latitude}&longitude=${place.longitude}&start_date=${date}&end_date=${date}&daily=${DAILY}&timezone=auto`;

  let answer: string;
  if (d && temp_max_c != null) {
    // The grid cell the API reports is where the figures come from; the geocoded point is only the request.
    const cell = d.grid_lat != null && d.grid_lon != null
      ? `grid cell ${d.grid_lat.toFixed(2)}, ${d.grid_lon.toFixed(2)}`
      : `requested point ${place.latitude.toFixed(2)}, ${place.longitude.toFixed(2)}`;
    answer = `Weather for ${locationName} on ${date}: high ${temp_max_c}°C, low ${temp_min_c}°C, precipitation ${precipitation_mm ?? 0} mm, ${condition ?? 'conditions recorded'}. A forecast for that day verifies when its claimed high, low or rainfall falls within the range reported here. Source: ${d.source}, ${cell}${d.timezone ? ` (${d.timezone})` : ''}.`;
  } else {
    answer = `No daily weather is published for ${locationName} on ${date} (${place.latitude.toFixed(2)}, ${place.longitude.toFixed(2)}): the date is outside the range the historical weather archive covers. Source: ${ARCHIVE_SOURCE}.`;
  }
  const brief = temp_max_c != null
    ? `${locationName} ${date}: high ${temp_max_c}°C, low ${temp_min_c}°C, ${precipitation_mm ?? 0} mm`
    : `${locationName} ${date}: no record`;

  return {
    answer,
    brief: brief.slice(0, 80),
    location: locationName,
    date,
    temp_max_c,
    temp_min_c,
    precipitation_mm,
    condition,
    weather_code: d?.code ?? null,
    latitude: place.latitude,
    longitude: place.longitude,
    timezone: d?.timezone ?? place.timezone ?? null,
    country: place.country ?? null,
    source: d?.source ?? ARCHIVE_SOURCE,
    source_url: sourceUrl,
  };
}
