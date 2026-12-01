/**
 * One site end to end: free public reads, three Telegraph asks, the decision,
 * and observed-versus-forecast accountability. Never throws.
 *
 * Telegraph asks (exact live intents and params, read 2026-12-01 from
 * GET /engine/v1/intents/<name>):
 *  - WEATHER_FORECAST_GENERAL {location, window_hours: 72}: high/low over the window
 *  - STORM_ALERT_GENERAL {location, window_hours: 72}: rain total, peak gust, risk
 *  - WEATHER_FORECAST_VERIFY_GENERAL {location, date: yesterday}: the recorded
 *    weather, checked against the station; if it disagrees or is missing, one
 *    pinned second opinion from a station-based miner.
 */
import type { Bought, Buyer } from '../treasury/buyer.js';
import type { Site } from './sites.js';
import { readForecast, readObservations, readPreviousRuns, type Forecast, type Observations, type PreviousRuns } from './sources.js';
import {
  accountability, addDays, corroborate, impactFor, local, maeByLead, observedDays, observedRain9am, recheckLedger, windowRef,
  type AccountabilityRow, type Impact, type LedgerForecast, type ObservedDay, type Recheck, type TelegraphCheck,
} from './impact.js';
import { decideThreshold, type SiteDecision } from './decide.js';

/** Station-based WEATHER_FORECAST_VERIFY_GENERAL miners for a second opinion, in order (AviationWeather METAR archive; Open-Meteo verify). */
export const VERIFY_SECOND = ['170041', '9603'];

export interface SiteRun {
  site: Site;
  startedAt: string;
  localToday: string;
  forecast: Forecast;
  observations: Omit<Observations, 'obs'> & { count: number; first: string | null; last: string | null };
  previousRuns: Omit<PreviousRuns, 'time' | 'temp' | 'precip'> & { hours: number };
  impacts: Impact[];
  telegraph: TelegraphCheck[];
  decisions: SiteDecision[];
  observedDays: ObservedDay[];
  observedRain9am: Array<{ from: string; mm: number }>;
  accountability: { rows: AccountabilityRow[]; maeByLead: ReturnType<typeof maeByLead> };
  ledgerRechecks: Recheck[];
  /** Forecasts recorded by this run, re-checked by later runs */
  ledger: LedgerForecast[];
  costUsd: number;
  asks: number;
  latencyMs: number;
}

export interface SiteDeps {
  readForecast?: typeof readForecast;
  readObservations?: typeof readObservations;
  readPreviousRuns?: typeof readPreviousRuns;
  now?: () => Date;
}

export async function runSite(site: Site, buyer: Buyer, priorLedger: LedgerForecast[], deps: SiteDeps = {}): Promise<SiteRun> {
  const t0 = Date.now();
  const now = (deps.now ?? (() => new Date()))();
  const startedAt = now.toISOString();
  const today = local(startedAt, site.tz).date;
  const yesterday = addDays(today, -1);
  const loc = site.telegraphLocation;

  const [forecast, obsRead, prev, fc, storm, verify] = await Promise.all([
    (deps.readForecast ?? readForecast)(site),
    (deps.readObservations ?? readObservations)(site),
    (deps.readPreviousRuns ?? readPreviousRuns)(site),
    buyer.ask(`${site.id}-forecast`, `${site.name}: 72 h forecast`, 'WEATHER_FORECAST_GENERAL', { location: loc, window_hours: 72 }),
    buyer.ask(`${site.id}-storm`, `${site.name}: 72 h storm risk`, 'STORM_ALERT_GENERAL', { location: loc, window_hours: 72 }),
    buyer.ask(`${site.id}-verify`, `${site.name}: recorded weather ${yesterday}`, 'WEATHER_FORECAST_VERIFY_GENERAL', { location: loc, date: yesterday }),
  ]);

  const impacts = site.thresholds.map((t) => impactFor(t, forecast.byModel, today, startedAt, site.tz));
  const obsDays = observedDays(obsRead.obs, site.tz);
  const rain = observedRain9am(obsRead.obs, site.tz);
  const yObs = obsDays.find((d) => d.date === yesterday) ?? null;

  const within = (tol: number) => (a: number, r: number) => Math.abs(a - r) <= tol;
  const ref = (v: 'temp_max_c' | 'temp_min_c' | 'precip_mm' | 'gust_kmh', agg: 'max' | 'min' | 'sum') => windowRef(forecast.byModel, today, 3, v, agg);
  const verifyCheck = (b: Bought) => corroborate(b, site, 'temp_max_c', yObs?.tmax ?? null, yObs ? `${obsRead.station} observed max ${yesterday}` : `no complete station day for ${yesterday}`, within(2), '±2 °C');
  const checks: TelegraphCheck[] = [
    corroborate(fc, site, 'temp_max_c', ref('temp_max_c', 'max'), 'mean of ECMWF and GFS 3-day max', within(3), '±3 °C'),
    corroborate(fc, site, 'temp_min_c', ref('temp_min_c', 'min'), 'mean of ECMWF and GFS 3-day min', within(3), '±3 °C'),
    corroborate(storm, site, 'precipitation_mm', ref('precip_mm', 'sum'), 'mean of ECMWF and GFS 3-day total', (a, r) => Math.abs(a - r) <= Math.max(5, r * 0.5), '±max(5 mm, 50%)'),
    corroborate(storm, site, 'peak_gust_kmh', ref('gust_kmh', 'max'), 'mean of ECMWF and GFS 3-day peak gust', within(20), '±20 km/h'),
    verifyCheck(verify),
  ];
  // A second opinion on the recorded weather only when the first answer did not check out.
  const first = checks[checks.length - 1]!;
  if (first.result !== 'agrees' && yObs) {
    for (const m of VERIFY_SECOND.filter((x) => x !== verify.minerId)) {
      const b = await buyer.askPinned(`${site.id}-verify-${m}`, `${site.name}: recorded weather ${yesterday}, second opinion`, m, 'WEATHER_FORECAST_VERIFY_GENERAL', { location: loc, date: yesterday });
      checks.push(verifyCheck(b));
      if (b.ok) break;
    }
  }

  const decisions = impacts.map((i) => decideThreshold(i, checks));
  const rows = prev.ok ? accountability(prev, obsDays, rain) : [];
  const ledger: LedgerForecast[] = [];
  for (const [model, days] of Object.entries(forecast.byModel)) {
    for (const d of (days ?? []).filter((x) => x.date > today && x.date <= addDays(today, 7))) {
      ledger.push({ site: site.id, issuedAt: startedAt, issuedLocalDate: today, model, date: d.date, temp_max_c: d.temp_max_c, temp_min_c: d.temp_min_c });
    }
  }
  const seen = new Set<string>();
  const costUsd = Number(checks.filter((c) => !seen.has(c.key) && seen.add(c.key)).reduce((s, c) => s + (c.costUsd ?? 0), 0).toFixed(6));
  return {
    site, startedAt, localToday: today, forecast,
    observations: { ok: obsRead.ok, station: obsRead.station, url: obsRead.url, readAt: obsRead.readAt, error: obsRead.error, count: obsRead.obs.length, first: obsRead.obs[0]?.utc ?? null, last: obsRead.obs[obsRead.obs.length - 1]?.utc ?? null },
    previousRuns: { ok: prev.ok, url: prev.url, readAt: prev.readAt, error: prev.error, hours: prev.time.length },
    impacts, telegraph: checks, decisions, observedDays: obsDays, observedRain9am: rain,
    accountability: { rows, maeByLead: maeByLead(rows) },
    ledgerRechecks: recheckLedger(priorLedger, site.id, obsDays),
    ledger, costUsd, asks: seen.size, latencyMs: Date.now() - t0,
  };
}
