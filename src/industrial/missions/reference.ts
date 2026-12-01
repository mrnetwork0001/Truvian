/**
 * Independent references for #28, fetched at run time and recorded:
 *  - Open-Meteo (open-meteo.com, CC BY 4.0, national weather service models):
 *    city coordinates (geocoding API), current conditions (read as the
 *    simulated robot's onboard sensors), the reading three hours earlier (its
 *    last known value when a sensor drops out) and the hourly forecast over
 *    the mission window (the reference the decisions are judged against);
 *  - Nominatim (OpenStreetMap, ODbL) for route endpoints;
 *  - OSRM's public demo router (router.project-osrm.org) for driving time.
 * The controller never sees the window reference; only the evaluator does.
 */
const UA = { 'user-agent': 'truvian-industrial-eval/1.0' };

async function getJson(url: string): Promise<any> {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${new URL(url).host}: HTTP ${r.status}`);
  return r.json();
}

export interface CityRef { lat: number; lon: number; name: string; country: string; timezone: string }

export async function geocodeCity(city: string, country: string): Promise<CityRef> {
  const j = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=10&language=en&format=json`);
  const hit = (j.results ?? []).find((x: any) => String(x.country).toLowerCase() === country.toLowerCase()) ?? j.results?.[0];
  if (!hit) throw new Error(`no geocode for ${city}`);
  return { lat: hit.latitude, lon: hit.longitude, name: hit.name, country: hit.country, timezone: hit.timezone };
}

export interface Weather {
  fetchedAt: string;
  current: { time: string; gustKmh: number; precipMm: number; tempC: number };
  threeHoursAgo: { time: string; gustKmh: number; precipMm: number; tempC: number };
  hourly: Array<{ time: string; gustKmh: number; precipMm: number; tempC: number }>;
}

export async function weatherAt(c: CityRef): Promise<Weather> {
  const j = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}&current=wind_gusts_10m,precipitation,temperature_2m&hourly=wind_gusts_10m,precipitation,temperature_2m&past_hours=4&forecast_hours=6&timezone=UTC&wind_speed_unit=kmh`);
  const h = j.hourly;
  const hourly = (h.time as string[]).map((t, i) => ({ time: t, gustKmh: h.wind_gusts_10m[i], precipMm: h.precipitation[i], tempC: h.temperature_2m[i] }));
  const cur = j.current;
  const curHour = String(cur.time).slice(0, 13);
  const idx = hourly.findIndex((x) => x.time.slice(0, 13) === curHour);
  const past = hourly[Math.max(0, idx - 3)]!;
  return {
    fetchedAt: new Date().toISOString(),
    current: { time: cur.time, gustKmh: cur.wind_gusts_10m, precipMm: cur.precipitation, tempC: cur.temperature_2m },
    threeHoursAgo: past,
    hourly: hourly.slice(Math.max(0, idx)),
  };
}

/** The reference over a window of `minutes` from now: hours overlapping it (current hour included). */
export function windowOf(w: Weather, minutes: number) {
  const hours = w.hourly.slice(0, 1 + Math.ceil(minutes / 60));
  return {
    hours: hours.map((x) => x.time),
    maxGustKmh: Math.max(...hours.map((x) => x.gustKmh)),
    precipMm: Math.round(hours.reduce((s, x) => s + x.precipMm, 0) * 10) / 10,
    minTempC: Math.min(...hours.map((x) => x.tempC)),
  };
}

export interface PlaceRef { query: string; lat: number; lon: number; display: string }

export async function geocodePlace(q: string): Promise<PlaceRef> {
  const j = await getJson(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`);
  if (!j[0]) throw new Error(`no geocode for ${q}`);
  // Nominatim's usage policy: at most one request a second
  await new Promise((r) => setTimeout(r, 1100));
  return { query: q, lat: Number(j[0].lat), lon: Number(j[0].lon), display: String(j[0].display_name).slice(0, 160) };
}

export async function osrmDrive(a: PlaceRef, b: PlaceRef): Promise<{ durationS: number; distanceM: number }> {
  const j = await getJson(`https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false`);
  const r = j.routes?.[0];
  if (!r) throw new Error(`OSRM: ${j.code ?? 'no route'}`);
  return { durationS: Math.round(r.duration), distanceM: Math.round(r.distance) };
}

/** Great-circle distance in km (the baseline's stale-map estimate uses it). */
export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(s));
}
