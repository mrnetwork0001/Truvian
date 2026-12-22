/**
 * WEATHER_CHECK_TEMPERATURE: the current air temperature at a place, and
 * WEATHER_FORECAST_GENERAL: the forecast high, low, peak chance of
 * precipitation and condition over the next N hours.
 *
 * The place is a city or place name, resolved with Open-Meteo's geocoding API
 * (the same resolver as the weather-verify miner: "Paris, Texas" and
 * "Portland, OR" pick the right one), or a "latitude,longitude" pair.
 *
 * Current temperature: the median of three services read live, each from its
 * own model or observations: Open-Meteo's current conditions (15-minute
 * model data), MET Norway's locationforecast (the instant nearest now) and
 * wttr.in's current condition. Services can differ by a degree or two at the
 * same moment; the median keeps one outlier from setting the answer.
 *
 * Forecast: Open-Meteo's hourly forecast for the window starting at the
 * current hour: the highest and lowest hourly temperature, the peak hourly
 * chance of precipitation, and the most severe WMO weather code in the window
 * (Open-Meteo's own rule for a day's weather code).
 */
import { geocode } from '../weather/verify.js';
import { LiveInputError, LiveUpstreamError, TtlCache, gather, getJson, median, round, type SourceMiss, type SourceValue } from './common.js';

export interface Place { label: string; latitude: number; longitude: number; country: string | null; timezone: string | null }

const COORDS = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

export async function resolvePlace(raw: string): Promise<Place> {
  const input = String(raw ?? '').trim();
  if (!input) throw new LiveInputError('location is required: a city or place name such as London, or "latitude,longitude"');
  if (input.length > 120) throw new LiveInputError('location is longer than 120 characters');
  const m = COORDS.exec(input);
  if (m) {
    const latitude = Number(m[1]), longitude = Number(m[2]);
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) throw new LiveInputError('coordinates out of range: latitude must be within ±90 and longitude within ±180');
    return { label: `${latitude}, ${longitude}`, latitude, longitude, country: null, timezone: null };
  }
  const g = await geocode(input);
  const parts = [g.name, g.admin1 && g.admin1 !== g.name ? g.admin1 : null, g.country].filter(Boolean);
  return { label: parts.join(', '), latitude: g.latitude, longitude: g.longitude, country: g.country ?? null, timezone: g.timezone ?? null };
}

const WMO: Record<number, string> = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'depositing rime fog',
  51: 'light drizzle', 53: 'moderate drizzle', 55: 'dense drizzle', 56: 'light freezing drizzle', 57: 'dense freezing drizzle',
  61: 'slight rain', 63: 'moderate rain', 65: 'heavy rain', 66: 'light freezing rain', 67: 'heavy freezing rain',
  71: 'slight snow fall', 73: 'moderate snow fall', 75: 'heavy snow fall', 77: 'snow grains',
  80: 'slight rain showers', 81: 'moderate rain showers', 82: 'violent rain showers', 85: 'slight snow showers', 86: 'heavy snow showers',
  95: 'thunderstorm', 96: 'thunderstorm with slight hail', 99: 'thunderstorm with heavy hail',
};

const fix4 = (x: number) => Number(x.toFixed(4));

// ---------------------------------------------------------------- current temperature

export interface TemperatureAnswer {
  answer: string; brief: string; location: string; latitude: number; longitude: number;
  temperature_c: number; method: string; sources: SourceValue[]; missed: SourceMiss[]; source: string; read_at: string;
}

const tempCache = new TtlCache<TemperatureAnswer>(5 * 60_000, 2000);

/** The gather() helper keeps only positive values; temperatures can be zero or below, so shift by 273.15 (kelvin) and back. */
const K = 273.15;

export async function temperatureNow(rawLocation: string): Promise<TemperatureAnswer> {
  const place = await resolvePlace(rawLocation);
  const key = `${fix4(place.latitude)},${fix4(place.longitude)}`;
  const hit = tempCache.get(key);
  if (hit) return { ...hit, location: place.label };
  const lat = fix4(place.latitude), lon = fix4(place.longitude);
  const now = Date.now();
  const { ok, missed } = await gather([
    {
      name: 'Open-Meteo current conditions',
      url: `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m&timezone=UTC`,
      read: async () => {
        const d = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m&timezone=UTC`, { timeoutMs: 7_000 });
        const t = d?.current?.temperature_2m;
        return typeof t === 'number' ? { value: t + K, as_of: d.current.time ? `${d.current.time}Z` : null } : null;
      },
    },
    {
      name: 'MET Norway locationforecast',
      url: `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`,
      read: async () => {
        const d = await getJson(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`, { timeoutMs: 7_000 });
        const series: any[] = Array.isArray(d?.properties?.timeseries) ? d.properties.timeseries : [];
        let best: any = null;
        for (const e of series.slice(0, 6)) {
          if (!best || Math.abs(Date.parse(e.time) - now) < Math.abs(Date.parse(best.time) - now)) best = e;
        }
        const t = best?.data?.instant?.details?.air_temperature;
        return typeof t === 'number' ? { value: t + K, as_of: best.time } : null;
      },
    },
    {
      name: 'wttr.in current condition',
      url: `https://wttr.in/${lat},${lon}?format=j1`,
      read: async () => {
        const d = await getJson(`https://wttr.in/${lat},${lon}?format=j1`, { timeoutMs: 7_000 });
        const c = d?.current_condition?.[0];
        const t = c?.temp_C != null ? Number(c.temp_C) : NaN;
        return Number.isFinite(t) ? { value: t + K, as_of: c.localObsDateTime ?? null } : null;
      },
    },
  ]);
  if (!ok.length) throw new LiveUpstreamError(`no weather service answered for ${place.label}: ${missed.map((m) => `${m.name}: ${m.error}`).join('; ')}`);
  const sources = ok.map((s) => ({ ...s, value: round(s.value - K, 1) }));
  const t = round(median(sources.map((s) => s.value)), 1);
  const out: TemperatureAnswer = {
    answer: `The current air temperature in ${place.label} is ${t} °C: the median of ${sources.length} weather service${sources.length === 1 ? '' : 's'} read live (${sources.map((s) => `${s.name} ${s.value} °C`).join(', ')}).`,
    brief: `${place.label}: ${t} °C`,
    location: place.label,
    latitude: lat,
    longitude: lon,
    temperature_c: t,
    method: `median of ${sources.length} live services`,
    sources,
    missed,
    source: sources.map((s) => s.name).join('; '),
    read_at: new Date().toISOString(),
  };
  tempCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- forecast over a window

export interface ForecastAnswer {
  answer: string; brief: string; location: string; latitude: number; longitude: number; timezone: string | null;
  window_hours: number; when: string; window_start: string; window_end: string;
  temp_max_c: number; temp_min_c: number; precipitation_probability_pct: number | null;
  condition: string; weather_code: number | null; hours: number; source: string; source_url: string; read_at: string;
}

const forecastCache = new TtlCache<ForecastAnswer>(15 * 60_000, 2000);

export function parseWindow(raw: unknown): number {
  if (raw == null || raw === '') return 24;
  const s = String(raw).trim().toLowerCase();
  let n = Number(s);
  if (!Number.isFinite(n)) {
    const m = /^(\d+)\s*(h|hr|hrs|hour|hours|d|day|days)?$/.exec(s);
    if (!m) throw new LiveInputError('window_hours must be a whole number of hours from 1 to 240');
    n = Number(m[1]) * (m[2] && m[2].startsWith('d') ? 24 : 1);
  }
  if (!Number.isInteger(n) || n < 1 || n > 240) throw new LiveInputError('window_hours must be a whole number of hours from 1 to 240');
  return n;
}

export async function forecastWindow(rawLocation: string, rawWindow: unknown): Promise<ForecastAnswer> {
  const window = parseWindow(rawWindow);
  const place = await resolvePlace(rawLocation);
  const lat = fix4(place.latitude), lon = fix4(place.longitude);
  const key = `${lat},${lon}|${window}`;
  const hit = forecastCache.get(key);
  if (hit) return { ...hit, location: place.label };
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m,precipitation_probability,weather_code&forecast_hours=${window}&forecast_days=16&timezone=UTC`;
  let d: any;
  try {
    d = await getJson(url, { timeoutMs: 10_000 });
  } catch (err) {
    try { d = await getJson(url, { timeoutMs: 10_000 }); } catch {
      throw new LiveUpstreamError(`Open-Meteo forecast did not answer: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const h = d?.hourly ?? {};
  const times: string[] = Array.isArray(h.time) ? h.time.slice(0, window) : [];
  const temps: number[] = (Array.isArray(h.temperature_2m) ? h.temperature_2m.slice(0, window) : []).filter((x: unknown): x is number => typeof x === 'number');
  if (!times.length || !temps.length) throw new LiveUpstreamError('Open-Meteo returned no hourly forecast for this place');
  const probs: number[] = (Array.isArray(h.precipitation_probability) ? h.precipitation_probability.slice(0, window) : []).filter((x: unknown): x is number => typeof x === 'number');
  const codes: number[] = (Array.isArray(h.weather_code) ? h.weather_code.slice(0, window) : []).filter((x: unknown): x is number => typeof x === 'number');
  const tMax = round(Math.max(...temps), 1);
  const tMin = round(Math.min(...temps), 1);
  const pMax = probs.length ? Math.max(...probs) : null;
  const code = codes.length ? Math.max(...codes) : null;
  const condition = code == null ? 'unknown' : WMO[code] ?? `WMO code ${code}`;
  const endMs = Date.parse(`${times[0]}:00Z`) + window * 3600_000;
  const end = new Date(endMs).toISOString().replace(/:00\.000Z$/, 'Z');
  const startIso = new Date(Date.parse(`${times[0]}:00Z`)).toISOString().replace(/:00\.000Z$/, 'Z');
  const when = `next ${window} hour${window === 1 ? '' : 's'}: ${startIso} to ${end} (UTC)`;
  const out: ForecastAnswer = {
    answer: `Forecast for ${place.label} over the next ${window} hour${window === 1 ? '' : 's'} (${startIso} to ${end} UTC): high ${tMax} °C, low ${tMin} °C, ${pMax == null ? 'no precipitation probability published' : `peak chance of precipitation ${pMax}%`}, ${condition}. Source: Open-Meteo hourly forecast (best-match model).`,
    brief: `${place.label}: ${tMin}–${tMax} °C, ${pMax ?? '?'}% rain`,
    location: place.label,
    latitude: lat,
    longitude: lon,
    timezone: place.timezone,
    window_hours: window,
    when,
    window_start: startIso,
    window_end: end,
    temp_max_c: tMax,
    temp_min_c: tMin,
    precipitation_probability_pct: pMax,
    condition,
    weather_code: code,
    hours: temps.length,
    source: 'Open-Meteo forecast API (hourly, best-match model)',
    source_url: url,
    read_at: new Date().toISOString(),
  };
  forecastCache.set(key, out);
  return out;
}
