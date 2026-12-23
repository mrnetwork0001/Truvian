/**
 * Truvian Weather miner: what was recorded at a place on a past date.
 *
 *   GET|POST /verify?location=Lisbon&date=2026-12-15   WEATHER_FORECAST_VERIFY_GENERAL
 *   GET      /health
 *
 * Every response leads with `answer`; `temp_max_c` is the scored field (the
 * recorded daily high, °C) with `temp_min_c`, `precipitation_mm` and
 * `condition` alongside. 400 for a missing location or unreadable or future
 * date, 404 for a place the geocoder does not know, 502 when Open-Meteo did
 * not answer.
 *
 *   npx tsx src/weather/miner.ts   (port WEATHER_MINER_PORT, default 8803)
 */
import 'dotenv/config';
import Fastify from 'fastify';
import { WeatherInputError, WeatherNotFoundError, WeatherUpstreamError, verifyWeather } from './verify.js';

const TTL_MS = 6 * 3600_000;
const MAX_CACHE = 2000;
const cache = new Map<string, { at: number; value: unknown }>();

type Reply = { status: (n: number) => { send: (b: unknown) => unknown } };
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function buildWeatherMiner(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

  const verify = async (input: Record<string, unknown>, reply: Reply) => {
    const location = str(input.location ?? input.city ?? input.place ?? input.location_name ?? input.query).trim();
    const date = str(input.date ?? input.day ?? input.observed_date ?? input.window).trim();
    if (!location) {
      const message = 'location is required: a city or place name such as Lisbon';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    if (!date) {
      const message = 'date is required: a past date such as 2026-12-15';
      return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
    }
    const key = `${location.toLowerCase()}|${date.toLowerCase()}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    try {
      const value = await verifyWeather(location, date);
      cache.delete(key);
      cache.set(key, { at: Date.now(), value });
      while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value as string);
      return value;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (err instanceof WeatherInputError) return reply.status(400).send({ answer: `Not answered: ${message}.`, error: 'INVALID_INPUT', message });
      if (err instanceof WeatherNotFoundError) return reply.status(404).send({ answer: `Not found: ${message}.`, error: 'NOT_FOUND', message });
      if (err instanceof WeatherUpstreamError) return reply.status(502).send({ answer: `Not answered: ${message}.`, error: 'UPSTREAM_UNAVAILABLE', message });
      return reply.status(502).send({ answer: `Not answered: ${message}.`, error: 'UPSTREAM_UNAVAILABLE', message });
    }
  };

  app.get('/verify', async (req, reply) => verify((req.query ?? {}) as Record<string, unknown>, reply));
  app.post('/verify', async (req, reply) => verify((req.body ?? {}) as Record<string, unknown>, reply));
  app.get('/health', async () => ({ ok: true, intents: ['WEATHER_FORECAST_VERIFY_GENERAL'], sources: ['Open-Meteo geocoding API', 'Open-Meteo historical weather API (best-match series: ECMWF IFS and ERA5)', 'Open-Meteo forecast API (past days fallback)'] }));
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = buildWeatherMiner();
  const port = Number(process.env.WEATHER_MINER_PORT ?? 8803);
  await app.listen({ port, host: process.env.WEATHER_MINER_HOST ?? '127.0.0.1' });
}
