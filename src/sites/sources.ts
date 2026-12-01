/**
 * Independent public weather sources for the site tool, read by Truvian
 * itself (free, no key). Shapes checked against live responses on 2026-12-01.
 *
 *  - Open-Meteo forecast API (api.open-meteo.com/v1/forecast): daily values
 *    from two independent global models, ECMWF IFS 0.25° and NOAA GFS, so the
 *    spread between them is visible. https://open-meteo.com/en/docs
 *  - Open-Meteo previous-runs API (previous-runs-api.open-meteo.com): what
 *    those forecasts said 1..5 days before each hour, for past days; the
 *    forecast half of observed-versus-forecast. https://open-meteo.com/en/docs/previous-runs-api
 *  - Bureau of Meteorology station observations (www.bom.gov.au/fwo/...json):
 *    the last 72 hours, half-hourly, with rain since 9 am. © Commonwealth of
 *    Australia, Bureau of Meteorology.
 *  - US National Weather Service station observations (api.weather.gov):
 *    about the last 7 days, hourly.
 */
import type { Site } from './sites.js';

export const MODELS = ['ecmwf_ifs025', 'gfs_seamless'] as const;
export type Model = (typeof MODELS)[number];

export interface Day {
  date: string;
  temp_max_c: number | null;
  temp_min_c: number | null;
  precip_mm: number | null;
  gust_kmh: number | null;
}

export interface Forecast {
  ok: boolean;
  url: string;
  readAt: string;
  /** Grid point the API used (it snaps to the model grid) */
  gridLat: number | null;
  gridLon: number | null;
  byModel: Partial<Record<Model, Day[]>>;
  error: string | null;
}

export interface Obs {
  /** UTC time, ISO */
  utc: string;
  temp_c: number | null;
  gust_kmh: number | null;
  /** BOM only: rain since 9 am local, mm */
  rainSince9am: number | null;
}

export interface Observations {
  ok: boolean;
  station: string;
  url: string;
  readAt: string;
  obs: Obs[];
  error: string | null;
}

export interface PreviousRuns {
  ok: boolean;
  url: string;
  readAt: string;
  /** Local times (site time zone), hourly */
  time: string[];
  /** lead (0..5 days) -> hourly temperature / precipitation */
  temp: Record<number, Array<number | null>>;
  precip: Record<number, Array<number | null>>;
  error: string | null;
}

const UA = { 'user-agent': 'site-weather-check/1.0' };
const LEADS = [0, 1, 2, 3, 4, 5];

async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`http ${res.status}`);
  return res.json();
}

const nums = (a: unknown): Array<number | null> => (Array.isArray(a) ? a.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)) : []);

export async function readForecast(site: Site, days = 14): Promise<Forecast> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${site.lat}&longitude=${site.lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max&timezone=${encodeURIComponent(site.tz)}&forecast_days=${days}&models=${MODELS.join(',')}`;
  const readAt = new Date().toISOString();
  try {
    const body = (await getJson(url)) as { latitude?: number; longitude?: number; daily?: Record<string, unknown> };
    const d = body.daily ?? {};
    const dates = Array.isArray(d.time) ? (d.time as string[]) : [];
    const byModel: Partial<Record<Model, Day[]>> = {};
    for (const m of MODELS) {
      const tmax = nums(d[`temperature_2m_max_${m}`]);
      const tmin = nums(d[`temperature_2m_min_${m}`]);
      const pr = nums(d[`precipitation_sum_${m}`]);
      const gu = nums(d[`wind_gusts_10m_max_${m}`]);
      byModel[m] = dates.map((date, i) => ({ date, temp_max_c: tmax[i] ?? null, temp_min_c: tmin[i] ?? null, precip_mm: pr[i] ?? null, gust_kmh: gu[i] ?? null }));
    }
    return { ok: dates.length > 0, url, readAt, gridLat: body.latitude ?? null, gridLon: body.longitude ?? null, byModel, error: dates.length ? null : 'no daily values' };
  } catch (err) {
    return { ok: false, url, readAt, gridLat: null, gridLon: null, byModel: {}, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function readPreviousRuns(site: Site, pastDays = 7): Promise<PreviousRuns> {
  const vars = LEADS.flatMap((n) => (n === 0 ? ['temperature_2m', 'precipitation'] : [`temperature_2m_previous_day${n}`, `precipitation_previous_day${n}`]));
  const url = `https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${site.lat}&longitude=${site.lon}&hourly=${vars.join(',')}&past_days=${pastDays}&forecast_days=1&timezone=${encodeURIComponent(site.tz)}`;
  const readAt = new Date().toISOString();
  try {
    const body = (await getJson(url)) as { hourly?: Record<string, unknown> };
    const h = body.hourly ?? {};
    const temp: Record<number, Array<number | null>> = {};
    const precip: Record<number, Array<number | null>> = {};
    for (const n of LEADS) {
      temp[n] = nums(h[n === 0 ? 'temperature_2m' : `temperature_2m_previous_day${n}`]);
      precip[n] = nums(h[n === 0 ? 'precipitation' : `precipitation_previous_day${n}`]);
    }
    const time = Array.isArray(h.time) ? (h.time as string[]) : [];
    return { ok: time.length > 0, url, readAt, time, temp, precip, error: time.length ? null : 'no hourly values' };
  } catch (err) {
    return { ok: false, url, readAt, time: [], temp: {}, precip: {}, error: err instanceof Error ? err.message : String(err) };
  }
}

/** BOM's local timestamp (aifstime_utc, "YYYYMMDDHHmmss" in UTC) as ISO. Pure. */
export function bomUtc(s: unknown): string | null {
  if (typeof s !== 'string' || !/^\d{14}$/.test(s)) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}Z`;
}

/** BOM observation rows to Obs. Pure. */
export function parseBom(body: unknown): Obs[] {
  const data = (body as { observations?: { data?: unknown } })?.observations?.data;
  if (!Array.isArray(data)) return [];
  const out: Obs[] = [];
  for (const r of data as Array<Record<string, unknown>>) {
    const utc = bomUtc(r.aifstime_utc);
    if (!utc) continue;
    const rain = typeof r.rain_trace === 'string' && r.rain_trace.trim() !== '' && r.rain_trace !== '-' ? Number(r.rain_trace) : null;
    out.push({
      utc,
      temp_c: typeof r.air_temp === 'number' ? r.air_temp : null,
      gust_kmh: typeof r.gust_kmh === 'number' ? r.gust_kmh : null,
      rainSince9am: rain !== null && Number.isFinite(rain) ? rain : null,
    });
  }
  return out.sort((a, b) => a.utc.localeCompare(b.utc));
}

/** NWS observation features to Obs (temperature in degC, gust km/h). Pure. */
export function parseNws(body: unknown): Obs[] {
  const feats = (body as { features?: unknown })?.features;
  if (!Array.isArray(feats)) return [];
  const val = (q: unknown) => {
    const v = (q as { value?: unknown })?.value;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  const out: Obs[] = [];
  for (const f of feats as Array<{ properties?: Record<string, unknown> }>) {
    const p = f.properties ?? {};
    if (typeof p.timestamp !== 'string') continue;
    out.push({ utc: new Date(p.timestamp).toISOString(), temp_c: val(p.temperature), gust_kmh: val(p.windGust), rainSince9am: null });
  }
  return out.sort((a, b) => a.utc.localeCompare(b.utc));
}

export async function readObservations(site: Site): Promise<Observations> {
  const readAt = new Date().toISOString();
  const o = site.observer;
  try {
    if (o.kind === 'bom') {
      const obs = parseBom(await getJson(o.url, { 'user-agent': 'Mozilla/5.0 (compatible; site-weather-check/1.0)' }));
      return { ok: obs.length > 0, station: o.station, url: o.url, readAt, obs, error: obs.length ? null : 'no rows' };
    }
    const obs = parseNws(await getJson(`${o.url}?limit=500`, UA));
    return { ok: obs.length > 0, station: o.station, url: o.url, readAt, obs, error: obs.length ? null : 'no rows' };
  } catch (err) {
    return { ok: false, station: o.station, url: o.url, readAt, obs: [], error: err instanceof Error ? err.message : String(err) };
  }
}
