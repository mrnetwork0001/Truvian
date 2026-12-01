/**
 * Market facts from public sources, read on each run:
 *  - ECB euro foreign exchange reference rates (daily and the last 90 days),
 *    https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html
 *    (published around 16:00 CET on TARGET working days; quoted as currency per euro).
 *  - Drewry World Container Index, the weekly assessment in the text of
 *    https://www.drewry.co.uk/supply-chain-advisors/supply-chain-expertise/world-container-index-assessed-by-drewry
 *    (spot rates per 40ft from Shanghai; the page names its assessment date). Read and checked by
 *    hand on 1 Dec 2026: assessment of Thursday 26 Nov 2026, composite $4,032, Shanghai-Rotterdam
 *    $3,485, carriers' PSS of $1,000-$1,500 per 40ft on Asia-Europe effective 1 December.
 * Readers never throw.
 */
import { createHash } from 'node:crypto';

export const ECB_DAILY = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
export const ECB_90D = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist-90d.xml';
export const WCI_URL = 'https://www.drewry.co.uk/supply-chain-advisors/supply-chain-expertise/world-container-index-assessed-by-drewry';

export interface EcbDay { date: string; perEur: Record<string, number> }

/** Days out of an ECB eurofxref XML document, newest first. Pure. */
export function parseEcb(xml: string): EcbDay[] {
  const days: EcbDay[] = [];
  for (const m of xml.matchAll(/<Cube time=['"](\d{4}-\d{2}-\d{2})['"]>([\s\S]*?)<\/Cube>/g)) {
    const perEur: Record<string, number> = { EUR: 1 };
    for (const r of m[2]!.matchAll(/currency=['"]([A-Z]{3})['"] rate=['"]([\d.]+)['"]/g)) perEur[r[1]!] = Number(r[2]);
    days.push({ date: m[1]!, perEur });
  }
  return days.sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** Units of `to` per one unit of `from` on an ECB day (cross through the euro). Pure. */
export function cross(day: EcbDay, from: string, to: string): number | null {
  const f = day.perEur[from], t = day.perEur[to];
  return f && t ? t / f : null;
}

export interface FxFacts {
  source: string;
  latest: EcbDay | null;
  history: EcbDay[];
  error: string | null;
}

export async function readEcb(): Promise<FxFacts> {
  try {
    const [d, h] = await Promise.all([ECB_DAILY, ECB_90D].map(async (u) => {
      const res = await fetch(u, { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'truvian-trade-desk/1.0' } });
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${u}`);
      return res.text();
    }));
    const latest = parseEcb(d!)[0] ?? null;
    const history = parseEcb(h!);
    return { source: ECB_90D, latest, history, error: latest ? null : 'no rates in the ECB daily file' };
  } catch (err) {
    return { source: ECB_90D, latest: null, history: [], error: err instanceof Error ? err.message : String(err) };
  }
}

/** Range of `to` per `from` over the history. Pure. */
export function fxRange(history: EcbDay[], from: string, to: string): { min: number; max: number; minDate: string; maxDate: string; days: number } | null {
  const pts = history.map((d) => ({ d: d.date, v: cross(d, from, to) })).filter((p): p is { d: string; v: number } => p.v !== null);
  if (!pts.length) return null;
  const lo = pts.reduce((a, b) => (b.v < a.v ? b : a)), hi = pts.reduce((a, b) => (b.v > a.v ? b : a));
  return { min: lo.v, max: hi.v, minDate: lo.d, maxDate: hi.d, days: pts.length };
}

export interface FreightIndex {
  source: string;
  assessedOn: string | null;
  compositeUsd40: number | null;
  shanghaiRotterdamUsd40: number | null;
  shanghaiGenoaUsd40: number | null;
  /** Peak season surcharge range carriers announced on Asia-Europe, per 40ft */
  pssAsiaEuropeUsd40: [number, number] | null;
  pssEffective: string | null;
  sentences: string[];
  sha256: string | null;
  error: string | null;
}

const money = (s: string) => Number(s.replace(/[$,]/g, ''));
const MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

/** The WCI figures out of the page text. Pure. */
export function parseWci(html: string): Omit<FreightIndex, 'source' | 'sha256' | 'error'> {
  const text = html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#8211;|&ndash;/g, '-').replace(/&rsquo;|&#8217;/g, "'").replace(/\s+/g, ' ').replace(/–/g, '-');
  const assessed = text.match(/assessment for \w+day,? (\d{1,2}) (\w{3})\w* (\d{4})/i);
  const composite = text.match(/World Container Index \(WCI\)[^.]*?(?:increased|decreased|rose|fell|remained|was|declined)[^.]*?\$([\d,]+) per 40ft/i);
  const rot = text.match(/Shanghai to Rotterdam[^.]*?\$([\d,]+) per 40ft/i);
  const gen = text.match(/Shanghai to Genoa[^.]*?\$([\d,]+) per 40ft/i);
  const pss = text.match(/PSS of \$([\d,]+)\s*-\s*\$([\d,]+) per 40ft container on the Asia-Europe[^.]*?effective (\d{1,2} \w+)/i);
  const sentences = text.split(/(?<=\.)\s+/).filter((s) => /\$[\d,]+ per 40ft|PSS|blank sailing|congestion/i.test(s)).slice(0, 8);
  return {
    assessedOn: assessed ? `${assessed[3]}-${MONTHS[assessed[2]!.slice(0, 3).toLowerCase()] ?? '??'}-${assessed[1]!.padStart(2, '0')}` : null,
    compositeUsd40: composite ? money(composite[1]!) : null,
    shanghaiRotterdamUsd40: rot ? money(rot[1]!) : null,
    shanghaiGenoaUsd40: gen ? money(gen[1]!) : null,
    pssAsiaEuropeUsd40: pss ? [money(pss[1]!), money(pss[2]!)] : null,
    pssEffective: pss ? pss[3]! : null,
    sentences,
  };
}

export async function readWci(): Promise<FreightIndex> {
  try {
    const res = await fetch(WCI_URL, { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36', accept: 'text/html' } });
    const html = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status} from Drewry`);
    return { source: WCI_URL, ...parseWci(html), sha256: createHash('sha256').update(html).digest('hex'), error: null };
  } catch (err) {
    return { source: WCI_URL, assessedOn: null, compositeUsd40: null, shanghaiRotterdamUsd40: null, shanghaiGenoaUsd40: null, pssAsiaEuropeUsd40: null, pssEffective: null, sentences: [], sha256: null, error: err instanceof Error ? err.message : String(err) };
  }
}
