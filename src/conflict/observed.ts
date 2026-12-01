/**
 * The independently observable evidence the conflict brief checks reported
 * claims against, each fetched with custody (URL, time, SHA-256):
 *
 *   IMF PortWatch   daily vessel transits through maritime chokepoints,
 *                   counted from AIS position reports (portwatch.imf.org,
 *                   ArcGIS feature service Daily_Chokepoints_Data)
 *   FRED            daily Brent (DCOILBRENTEU) and WTI (DCOILWTICO) spot
 *                   prices, US EIA data republished by the St. Louis Fed
 *   Sanctions lists the four official lists the legal pack reads
 *
 * Fetchers here; the readers are pure and tested offline.
 */
import { fetchWithCustody, type Custody } from '../legal/custody.js';
import { csvRows } from '../legal/sanctionsLists.js';

export interface DailyPoint { date: string; value: number }

export interface Chokepoint { id: string; name: string; series: DailyPoint[]; tankers: DailyPoint[] }

export const CHOKEPOINTS: Record<string, string> = {
  chokepoint6: 'Strait of Hormuz',
  chokepoint4: 'Bab el-Mandeb Strait',
  chokepoint1: 'Suez Canal',
  chokepoint7: 'Cape of Good Hope',
};

export const PORTWATCH_QUERY = 'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query';

export function portwatchUrl(ids: string[], since: string): string {
  const where = `portid IN (${ids.map((i) => `'${i}'`).join(',')}) AND date >= '${since}'`;
  return `${PORTWATCH_QUERY}?where=${encodeURIComponent(where)}&outFields=date,portid,portname,n_total,n_tanker&orderByFields=date%20ASC&resultRecordCount=4000&f=json`;
}

/** Read the ArcGIS query reply into one daily series per chokepoint. Pure. */
export function readPortwatch(json: unknown): Chokepoint[] {
  const feats = (json as { features?: Array<{ attributes?: Record<string, unknown> }> })?.features ?? [];
  const by = new Map<string, Chokepoint>();
  for (const ft of feats) {
    const a = ft.attributes ?? {};
    const id = String(a.portid ?? '');
    const date = typeof a.date === 'number' ? new Date(a.date).toISOString().slice(0, 10) : String(a.date ?? '').slice(0, 10);
    const n = Number(a.n_total), t = Number(a.n_tanker);
    if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(n)) continue;
    const c = by.get(id) ?? { id, name: String(a.portname ?? CHOKEPOINTS[id] ?? id), series: [], tankers: [] };
    c.series.push({ date, value: n });
    if (Number.isFinite(t)) c.tankers.push({ date, value: t });
    by.set(id, c);
  }
  for (const c of by.values()) { c.series.sort((x, y) => (x.date < y.date ? -1 : 1)); c.tankers.sort((x, y) => (x.date < y.date ? -1 : 1)); }
  return [...by.values()];
}

export async function fetchPortwatch(since: string): Promise<{ chokepoints: Chokepoint[]; custody: Custody }> {
  const r = await fetchWithCustody(portwatchUrl(Object.keys(CHOKEPOINTS), since), { accept: 'application/json' });
  let j: unknown = null;
  try { j = r.text ? JSON.parse(r.text) : null; } catch { j = null; }
  return { chokepoints: j ? readPortwatch(j) : [], custody: r.custody };
}

export const FRED_SERIES: Record<'Brent' | 'WTI', string> = { Brent: 'DCOILBRENTEU', WTI: 'DCOILWTICO' };

export function fredUrl(series: string, since: string): string {
  return `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${series}&cosd=${since}`;
}

/** Read a fredgraph.csv: a header, then date,value rows; "." or empty is no observation. Pure. */
export function readFred(text: string): DailyPoint[] {
  return csvRows(text).slice(1).flatMap((r) => {
    const date = (r[0] ?? '').trim(), v = Number((r[1] ?? '').trim());
    return /^\d{4}-\d{2}-\d{2}$/.test(date) && (r[1] ?? '').trim() !== '' && (r[1] ?? '').trim() !== '.' && Number.isFinite(v) ? [{ date, value: v }] : [];
  });
}

export async function fetchFred(benchmark: 'Brent' | 'WTI', since: string): Promise<{ series: DailyPoint[]; custody: Custody }> {
  const r = await fetchWithCustody(fredUrl(FRED_SERIES[benchmark], since));
  return { series: r.text ? readFred(r.text) : [], custody: r.custody };
}
