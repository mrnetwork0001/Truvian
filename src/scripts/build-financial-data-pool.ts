/**
 * Builds evaluation-pool rows for FINANCIAL_DATA_GENERAL: company fundamentals for a stated, past
 * fiscal quarter of a US-listed company — revenue, net income, operating income, diluted and basic
 * EPS, and year-over-year / quarter-over-quarter revenue growth.
 *
 * Every value is read from the company's SEC XBRL company facts (data.sec.gov companyfacts, the
 * original Form 10-Q or 10-K for the period) and must agree with an independent source run by
 * another organisation:
 *   - revenue, net income and operating income: Nasdaq's quarterly financials API
 *     (api.nasdaq.com/api/company/<SYM>/financials?frequency=2) and StockAnalysis.com's quarterly
 *     income statement. All three must agree to the reported rounding. Nasdaq's "Operating Income"
 *     is the GAAP line (it matches SEC OperatingIncomeLoss); StockAnalysis.com's "Operating Income"
 *     is an adjusted measure, so an operating-income case is kept only when all three agree.
 *   - diluted and basic EPS: SEC EarningsPerShareDiluted / EarningsPerShareBasic and
 *     StockAnalysis.com's quarterly income statement, to the reported cent (within $0.011).
 *   - annual revenue (for the full-year worse answer): SEC 10-K, Nasdaq's annual financials and
 *     StockAnalysis.com's annual income statement, all three.
 *   - comparison quarters (year-ago, prior quarter, the same-numbered calendar quarter): SEC XBRL
 *     and StockAnalysis.com, plus Nasdaq where its four-quarter window still holds the quarter;
 *     at least two independent organisations must agree. The truth states, for each comparison
 *     quarter separately, only the sources that actually carried that quarter: Nasdaq's window
 *     holds the prior quarter but not the year-ago quarter, and a fiscal Q4 has no standalone
 *     SEC XBRL quarter (it is in the 10-K only), so the year-ago quarter and the prior quarter
 *     can have different agreeing sources.
 * A case whose sources disagree is dropped, never relabelled.
 *
 * The fiscal period label is the one the SEC filing itself carries (fy/fp), and the period must
 * carry the same label in StockAnalysis.com's data; where the two conventions differ (some
 * January-ending retailers) the period is left out rather than guessed. Every quarter is a closed
 * historical period ending before AS_OF (default 2026-12-23), and the truth names the filing.
 *
 * Cases, each with the mistake it invites as the worse answer:
 *   - quarterly_vs_annual:  asks for one fiscal quarter's revenue; worse answer gives the completed
 *                           fiscal year's total revenue,
 *   - year_ago:             asks for one quarter's revenue; worse answer gives the year-ago quarter's,
 *   - yoy_vs_qoq:           asks for year-over-year revenue growth; worse answer gives the
 *                           quarter-over-quarter growth,
 *   - net_vs_operating:     asks for net income (or operating income); worse answer gives the other,
 *   - diluted_vs_basic:     asks for diluted EPS; worse answer gives basic EPS,
 *   - fiscal_vs_calendar:   an offset-fiscal-year company; asks for a fiscal quarter (say fiscal 2026
 *                           Q1, ended December 2025); worse answer gives the reported quarter that
 *                           ends in the same-numbered calendar quarter of the fiscal year's label
 *                           year (calendar Q1 2026). The truth names that quarter by its end date,
 *                           since a quarter ending early in a calendar quarter mostly covers the
 *                           one before,
 *   - unit_scale:           asks for revenue in billions; worse answer slips the scale by 1,000
 *                           (the millions figure labelled billions, or the billions figure labelled
 *                           millions).
 *
 * Companies the node has asked our miner about are left out (EXCLUDE_FILE, matched case-insensitively
 * on company names and tickers; its contents are never printed).
 *
 *   POOL_CACHE=<dir> EXCLUDE_FILE=... BATCH=fin-batch1 npx tsx src/scripts/build-financial-data-pool.ts \
 *     > evaluator/pool-registry/financial-data-batch1.jsonl \
 *     2> evaluator/pool-registry/financial-data-batch1.manifest.local
 *
 * POOL_CACHE keeps the fetched SEC, StockAnalysis.com and Nasdaq pages and the filing-URL check results
 * between runs, so a rebuild reads the same data and is byte-identical. The batch's salt is fin-batch1.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const SALT = process.env.BATCH ?? 'fin-batch1';
const AS_OF = process.env.AS_OF ?? '2026-12-23';
const CACHE = process.env.POOL_CACHE ?? '';
const SEC_UA = process.env.SEC_USER_AGENT ?? 'Truvian truth API https://truvian.xyz';
const POOL_UA = 'Truvian pool builder (https://github.com/mrnetwork0001/Truvian)';
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const NASDAQ_HEADERS = { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' };

const h = (s: string) => createHash('sha256').update(`${SALT}|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => h(key(a)).localeCompare(h(key(b))));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ exclusions

/** One asset name or ticker per line, kept outside the repository. Never printed. */
const EXCLUDE_LINES = (process.env.EXCLUDE_FILE ? readFileSync(process.env.EXCLUDE_FILE, 'utf8') : '')
  .split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** Case-insensitive match on the company name or its ticker; a "(TICKER)" suffix is a ticker. */
function isExcluded(ticker: string, name: string): boolean {
  const t = ticker.toLowerCase();
  const n = name.toLowerCase().replace(/\s+/g, ' ');
  for (const raw of EXCLUDE_LINES) {
    const line = raw.toLowerCase().replace(/\s+/g, ' ');
    const m = /\(([a-z0-9.\-]+)\)/.exec(line);
    if (m && m[1] === t) return true;
    const base = line.replace(/\([^)]*\)/g, '').trim();
    if (!base) continue;
    if (/^[a-z0-9.\-]{1,6}$/.test(base) && base === t) return true;
    if (base.length >= 3 && (n === base || n.includes(base) || base.includes(n))) return true;
  }
  return false;
}

// ------------------------------------------------------------------ universe

interface Company { ticker: string; name: string; exchange: string }

const COMPANIES: Company[] = [
  { ticker: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' },
  { ticker: 'MSFT', name: 'Microsoft Corporation', exchange: 'NASDAQ' },
  { ticker: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ' },
  { ticker: 'AVGO', name: 'Broadcom Inc.', exchange: 'NASDAQ' },
  { ticker: 'ORCL', name: 'Oracle Corporation', exchange: 'NYSE' },
  { ticker: 'CRM', name: 'Salesforce, Inc.', exchange: 'NYSE' },
  { ticker: 'ADBE', name: 'Adobe Inc.', exchange: 'NASDAQ' },
  { ticker: 'ADSK', name: 'Autodesk, Inc.', exchange: 'NASDAQ' },
  { ticker: 'COST', name: 'Costco Wholesale Corporation', exchange: 'NASDAQ' },
  { ticker: 'CSCO', name: 'Cisco Systems, Inc.', exchange: 'NASDAQ' },
  { ticker: 'ACN', name: 'Accenture plc', exchange: 'NYSE' },
  { ticker: 'IBM', name: 'International Business Machines Corporation', exchange: 'NYSE' },
  { ticker: 'INTC', name: 'Intel Corporation', exchange: 'NASDAQ' },
  { ticker: 'AMD', name: 'Advanced Micro Devices, Inc.', exchange: 'NASDAQ' },
  { ticker: 'QCOM', name: 'QUALCOMM Incorporated', exchange: 'NASDAQ' },
  { ticker: 'MU', name: 'Micron Technology, Inc.', exchange: 'NASDAQ' },
  { ticker: 'MRVL', name: 'Marvell Technology, Inc.', exchange: 'NASDAQ' },
  { ticker: 'AMZN', name: 'Amazon.com, Inc.', exchange: 'NASDAQ' },
  { ticker: 'GOOGL', name: 'Alphabet Inc.', exchange: 'NASDAQ' },
  { ticker: 'META', name: 'Meta Platforms, Inc.', exchange: 'NASDAQ' },
  { ticker: 'TSLA', name: 'Tesla, Inc.', exchange: 'NASDAQ' },
  { ticker: 'WMT', name: 'Walmart Inc.', exchange: 'NYSE' },
  { ticker: 'HD', name: 'The Home Depot, Inc.', exchange: 'NYSE' },
  { ticker: 'LOW', name: "Lowe's Companies, Inc.", exchange: 'NYSE' },
  { ticker: 'TGT', name: 'Target Corporation', exchange: 'NYSE' },
  { ticker: 'NKE', name: 'NIKE, Inc.', exchange: 'NYSE' },
  { ticker: 'MCD', name: "McDonald's Corporation", exchange: 'NYSE' },
  { ticker: 'SBUX', name: 'Starbucks Corporation', exchange: 'NASDAQ' },
  { ticker: 'DIS', name: 'The Walt Disney Company', exchange: 'NYSE' },
  { ticker: 'NFLX', name: 'Netflix, Inc.', exchange: 'NASDAQ' },
  { ticker: 'UBER', name: 'Uber Technologies, Inc.', exchange: 'NYSE' },
  { ticker: 'PYPL', name: 'PayPal Holdings, Inc.', exchange: 'NASDAQ' },
  { ticker: 'BKNG', name: 'Booking Holdings Inc.', exchange: 'NASDAQ' },
  { ticker: 'JNJ', name: 'Johnson & Johnson', exchange: 'NYSE' },
  { ticker: 'PFE', name: 'Pfizer Inc.', exchange: 'NYSE' },
  { ticker: 'MRK', name: 'Merck & Co., Inc.', exchange: 'NYSE' },
  { ticker: 'LLY', name: 'Eli Lilly and Company', exchange: 'NYSE' },
  { ticker: 'ABT', name: 'Abbott Laboratories', exchange: 'NYSE' },
  { ticker: 'TMO', name: 'Thermo Fisher Scientific Inc.', exchange: 'NYSE' },
  { ticker: 'AMGN', name: 'Amgen Inc.', exchange: 'NASDAQ' },
  { ticker: 'GILD', name: 'Gilead Sciences, Inc.', exchange: 'NASDAQ' },
  { ticker: 'ISRG', name: 'Intuitive Surgical, Inc.', exchange: 'NASDAQ' },
  { ticker: 'DHR', name: 'Danaher Corporation', exchange: 'NYSE' },
  { ticker: 'MDT', name: 'Medtronic plc', exchange: 'NYSE' },
  { ticker: 'KO', name: 'The Coca-Cola Company', exchange: 'NYSE' },
  { ticker: 'PEP', name: 'PepsiCo, Inc.', exchange: 'NASDAQ' },
  { ticker: 'PG', name: 'The Procter & Gamble Company', exchange: 'NYSE' },
  { ticker: 'XOM', name: 'Exxon Mobil Corporation', exchange: 'NYSE' },
  { ticker: 'CAT', name: 'Caterpillar Inc.', exchange: 'NYSE' },
  { ticker: 'DE', name: 'Deere & Company', exchange: 'NYSE' },
  { ticker: 'BA', name: 'The Boeing Company', exchange: 'NYSE' },
  { ticker: 'HON', name: 'Honeywell International Inc.', exchange: 'NASDAQ' },
  { ticker: 'GE', name: 'GE Aerospace', exchange: 'NYSE' },
  { ticker: 'RTX', name: 'RTX Corporation', exchange: 'NYSE' },
  { ticker: 'LMT', name: 'Lockheed Martin Corporation', exchange: 'NYSE' },
  { ticker: 'UPS', name: 'United Parcel Service, Inc.', exchange: 'NYSE' },
  { ticker: 'GM', name: 'General Motors Company', exchange: 'NYSE' },
  { ticker: 'CMCSA', name: 'Comcast Corporation', exchange: 'NASDAQ' },
  { ticker: 'TMUS', name: 'T-Mobile US, Inc.', exchange: 'NASDAQ' },
  { ticker: 'VZ', name: 'Verizon Communications Inc.', exchange: 'NYSE' },
  { ticker: 'T', name: 'AT&T Inc.', exchange: 'NYSE' },
  { ticker: 'V', name: 'Visa Inc.', exchange: 'NYSE' },
  { ticker: 'MA', name: 'Mastercard Incorporated', exchange: 'NYSE' },
  { ticker: 'LIN', name: 'Linde plc', exchange: 'NASDAQ' },
  { ticker: 'SHW', name: 'The Sherwin-Williams Company', exchange: 'NYSE' },
  { ticker: 'PANW', name: 'Palo Alto Networks, Inc.', exchange: 'NASDAQ' },
  { ticker: 'WDAY', name: 'Workday, Inc.', exchange: 'NASDAQ' },
  { ticker: 'SNOW', name: 'Snowflake Inc.', exchange: 'NYSE' },
  { ticker: 'HPQ', name: 'HP Inc.', exchange: 'NYSE' },
  { ticker: 'BBY', name: 'Best Buy Co., Inc.', exchange: 'NYSE' },
  { ticker: 'LULU', name: 'lululemon athletica inc.', exchange: 'NASDAQ' },
  { ticker: 'ROST', name: 'Ross Stores, Inc.', exchange: 'NASDAQ' },
  { ticker: 'DELL', name: 'Dell Technologies Inc.', exchange: 'NYSE' },
];

// ------------------------------------------------------------------ fetch and parse

const lastHit: Record<'sec' | 'sa' | 'nq', number> = { sec: 0, sa: 0, nq: 0 };
const MIN_GAP: Record<'sec' | 'sa' | 'nq', number> = { sec: 180, sa: 300, nq: 300 };

async function pacedFetch(host: 'sec' | 'sa' | 'nq', name: string, url: string, headers: Record<string, string>): Promise<string> {
  const file = CACHE ? `${CACHE}/${name}` : '';
  if (file && existsSync(file)) return readFileSync(file, 'utf8');
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = lastHit[host] + MIN_GAP[host] - Date.now();
    if (wait > 0) await sleep(wait);
    lastHit[host] = Date.now();
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(45_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (file) { mkdirSync(CACHE, { recursive: true }); writeFileSync(file, text); }
      return text;
    } catch (err) {
      lastErr = err;
      await sleep(1_500 * (attempt + 1));
    }
  }
  throw new Error(`${new URL(url).host}: ${(lastErr as Error).message}`);
}

const num = (s: unknown): number | null => {
  if (s == null) return null;
  const t = String(s).replace(/[$,]/g, '').trim();
  if (t === '' || t === '--') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

interface SaQuarter {
  datekey: string; fiscalYear: string; fiscalQuarter: string;
  revenue: number | null; opinc: number | null; netinc: number | null; netinccmn: number | null;
  epsBasic: number | null; epsdil: number | null;
}

/** The quarterly (or annual) income-statement data embedded in a StockAnalysis.com page. */
function parseStockAnalysis(html: string): Record<string, SaQuarter> {
  const at = html.indexOf('financialData:{datekey:');
  if (at < 0) return {};
  const chunk = html.slice(at, at + 60_000);
  const arr = (key: string): Array<string | number | null> | null => {
    const m = new RegExp(`(?:^|[,{])${key}:\\[([^\\]]*)\\]`).exec(chunk);
    if (!m) return null;
    return m[1]!.split(',').map((x) => {
      const t = x.trim();
      if (t === 'null') return null;
      return t.startsWith('"') ? t.slice(1, -1) : Number(t);
    });
  };
  const datekey = arr('datekey');
  if (!datekey) return {};
  const keys = ['fiscalYear', 'fiscalQuarter', 'revenue', 'opinc', 'netinc', 'netinccmn', 'epsBasic', 'epsdil'] as const;
  const cols: Record<string, Array<string | number | null> | null> = {};
  for (const k of keys) cols[k] = arr(k);
  const out: Record<string, SaQuarter> = {};
  datekey.forEach((d, i) => {
    if (typeof d !== 'string' || d === 'TTM') return;
    const g = (k: string) => cols[k]?.[i] ?? null;
    const n = (k: string) => { const v = g(k); return typeof v === 'number' && Number.isFinite(v) ? v : null; };
    out[d] = {
      datekey: d, fiscalYear: String(g('fiscalYear') ?? ''), fiscalQuarter: String(g('fiscalQuarter') ?? ''),
      revenue: n('revenue'), opinc: n('opinc'), netinc: n('netinc'), netinccmn: n('netinccmn'),
      epsBasic: n('epsBasic'), epsdil: n('epsdil'),
    };
  });
  return out;
}

interface NqQuarter { revenue: number | null; opinc: number | null; netinc: number | null }

/** Nasdaq's financials API: quarterly or annual income statement, in dollars. */
function parseNasdaq(json: any): Record<string, NqQuarter> {
  const t = json?.data?.incomeStatementTable;
  if (!t) return {};
  const dates = [t.headers?.value2, t.headers?.value3, t.headers?.value4, t.headers?.value5].map((s: unknown) => {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s ?? ''));
    return m ? `${m[3]}-${m[1]!.padStart(2, '0')}-${m[2]!.padStart(2, '0')}` : '';
  });
  const rows: Record<string, Array<number | null>> = {};
  for (const r of (t.rows ?? []) as Array<{ value1: string; value2: unknown; value3: unknown; value4: unknown; value5: unknown }>) {
    rows[r.value1] = [r.value2, r.value3, r.value4, r.value5].map((v) => { const n = num(v); return n == null ? null : n * 1000; });
  }
  const out: Record<string, NqQuarter> = {};
  dates.forEach((d: string, i: number) => {
    if (!d) return;
    out[d] = { revenue: rows['Total Revenue']?.[i] ?? null, opinc: rows['Operating Income']?.[i] ?? null, netinc: rows['Net Income']?.[i] ?? null };
  });
  return out;
}

const REV_TAGS = [
  'RevenueFromContractWithCustomerExcludingAssessedTax',
  'Revenues',
  'RevenueFromContractWithCustomerIncludingAssessedTax',
  'SalesRevenueNet',
  'SalesRevenueGoodsNet',
  'SalesRevenueServicesNet',
];

interface SecPeriod {
  end: string; fy: string; fp: string; accn: string; filed: string;
  revCandidates: Array<{ tag: string; val: number }>;
  opinc: number | null; netinc: number | null; epsDiluted: number | null; epsBasic: number | null;
}
interface SecAnnual { end: string; fy: string; accn: string; filed: string; candidates: Array<{ tag: string; val: number; accn: string; filed: string; fy: string }> }

function unitRows(f: any, unit: string): any[] {
  return Array.isArray(f?.units?.[unit]) ? f.units[unit] : [];
}
const daysBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 86_400_000;
const earliest = (xs: Array<{ filed: string }>) => xs.map((x) => x.filed).sort()[0] ?? '';

/** SEC XBRL company facts: standalone 10-Q quarters (original filing) and 10-K fiscal years. */
function parseSecFacts(json: any): { byDate: Record<string, SecPeriod>; annual: Record<string, SecAnnual> } {
  const gaap = json?.facts?.['us-gaap'] ?? {};
  const recs: Array<{ tag: string; start: string; end: string; val: number; fy: string; fp: string; accn: string; filed: string; form: string }> = [];
  for (const tag of [...REV_TAGS, 'OperatingIncomeLoss', 'NetIncomeLoss', 'EarningsPerShareDiluted', 'EarningsPerShareBasic']) {
    const f = gaap[tag];
    if (!f) continue;
    const units = tag.startsWith('EarningsPerShare') ? ['USD/shares'] : ['USD'];
    for (const unit of units) {
      for (const r of unitRows(f, unit)) {
        if (!r.start || !r.end) continue;
        const days = daysBetween(r.start, r.end);
        if (days < 60 || days > 120) continue;
        if (r.form !== '10-Q' || !['Q1', 'Q2', 'Q3'].includes(r.fp)) continue;
        recs.push({ tag, start: r.start, end: r.end, val: r.val, fy: String(r.fy ?? ''), fp: String(r.fp ?? ''), accn: String(r.accn ?? ''), filed: String(r.filed ?? ''), form: '10-Q' });
      }
    }
  }
  // For each end date, the original 10-Q is the earliest-filed accession reporting that quarter.
  const byEnd: Record<string, typeof recs> = {};
  for (const r of recs) (byEnd[r.end] ??= []).push(r);
  const byDate: Record<string, SecPeriod> = {};
  for (const [end, rs] of Object.entries(byEnd)) {
    const accns = [...new Set(rs.map((r) => r.accn))];
    accns.sort((a, b) => earliest(rs.filter((r) => r.accn === a)).localeCompare(earliest(rs.filter((r) => r.accn === b))));
    const accn = accns[0]!;
    const own = rs.filter((r) => r.accn === accn);
    const first = own[0]!;
    const latestByTag = new Map<string, { tag: string; val: number }>();
    for (const r of own) {
      if (REV_TAGS.includes(r.tag)) latestByTag.set(r.tag, { tag: r.tag, val: r.val });
    }
    byDate[end] = {
      end, fy: first.fy, fp: first.fp, accn, filed: first.filed,
      revCandidates: REV_TAGS.map((t) => latestByTag.get(t)).filter((x): x is { tag: string; val: number } => !!x),
      opinc: own.find((r) => r.tag === 'OperatingIncomeLoss')?.val ?? null,
      netinc: own.find((r) => r.tag === 'NetIncomeLoss')?.val ?? null,
      epsDiluted: own.find((r) => r.tag === 'EarningsPerShareDiluted')?.val ?? null,
      epsBasic: own.find((r) => r.tag === 'EarningsPerShareBasic')?.val ?? null,
    };
  }
  // 10-K fiscal-year totals; for each end date the original 10-K is the earliest-filed one reporting it.
  const annRows: Record<string, Array<{ tag: string; val: number; fy: string; accn: string; filed: string }>> = {};
  for (const tag of REV_TAGS) {
    const f = gaap[tag];
    if (!f) continue;
    for (const r of unitRows(f, 'USD')) {
      if (!r.start || !r.end || r.form !== '10-K' || r.fp !== 'FY') continue;
      const days = daysBetween(r.start, r.end);
      if (days < 350 || days > 380) continue;
      (annRows[r.end] ??= []).push({ tag, val: r.val, fy: String(r.fy ?? ''), accn: String(r.accn ?? ''), filed: String(r.filed ?? '') });
    }
  }
  const annual: Record<string, SecAnnual> = {};
  for (const [end, rs] of Object.entries(annRows)) {
    const ordered = [...rs].sort((a, b) => a.filed.localeCompare(b.filed));
    const first = ordered[0]!;
    const byTag = new Map<string, { tag: string; val: number; accn: string; filed: string; fy: string }>();
    for (const r of ordered) if (!byTag.has(r.tag)) byTag.set(r.tag, { tag: r.tag, val: r.val, accn: r.accn, filed: r.filed, fy: r.fy });
    annual[end] = {
      end, fy: first.fy, accn: first.accn, filed: first.filed,
      candidates: REV_TAGS.map((t) => byTag.get(t)).filter((x): x is { tag: string; val: number; accn: string; filed: string; fy: string } => !!x),
    };
  }
  return { byDate, annual };
}

// ------------------------------------------------------------------ agreement helpers

/** Rounding tolerance from the precision the SEC figure was reported to. */
function tol(v: number): number {
  if (Number.isInteger(v)) {
    if (v % 1_000_000 === 0) return 1_000_000;
    if (v % 1_000 === 0) return 1_000;
  }
  return Math.max(1, Math.abs(v) * 1e-6);
}
const near = (a: number | null | undefined, b: number | null | undefined, t: number) => a != null && b != null && Math.abs(a - b) <= t;
const epsNear = (a: number | null | undefined, b: number | null | undefined) => a != null && b != null && Math.round(a * 100) === Math.round(b * 100);

interface Value { val: number; sources: string[]; sec: boolean }

interface CompanyData {
  co: Company; cik: string;
  sec: { byDate: Record<string, SecPeriod>; annual: Record<string, SecAnnual> };
  sa: Record<string, SaQuarter>; saAnnual: Record<string, SaQuarter>;
  nq: Record<string, NqQuarter>; nqAnnual: Record<string, NqQuarter>;
  fyeMonth: number;
}

const SOURCES = { sec: 'SEC XBRL', sa: 'StockAnalysis.com', nq: 'Nasdaq' } as const;

function revOf(d: CompanyData, end: string): Value | null {
  const sec = d.sec.byDate[end], sa = d.sa[end], nq = d.nq[end];
  if (sec && sa) {
    for (const c of sec.revCandidates) {
      if (!near(c.val, sa.revenue, tol(c.val))) continue;
      if (nq && !near(c.val, nq.revenue, tol(c.val))) continue;
      const sources = [SOURCES.sec, SOURCES.sa, ...(nq ? [SOURCES.nq] : [])];
      return { val: c.val, sources, sec: true };
    }
    return null;
  }
  if (!sec && sa && nq && near(sa.revenue, nq.revenue, tol(nq.revenue ?? 0))) {
    return { val: sa.revenue!, sources: [SOURCES.sa, SOURCES.nq], sec: false };
  }
  return null;
}

function niOf(d: CompanyData, end: string): Value | null {
  const sec = d.sec.byDate[end], sa = d.sa[end], nq = d.nq[end];
  if (sec && sa) {
    if (sec.netinc == null || !near(sec.netinc, sa.netinc, tol(sec.netinc))) return null;
    if (nq && !near(sec.netinc, nq.netinc, tol(sec.netinc))) return null;
    return { val: sec.netinc, sources: [SOURCES.sec, SOURCES.sa, ...(nq ? [SOURCES.nq] : [])], sec: true };
  }
  if (!sec && sa && nq && near(sa.netinc, nq.netinc, tol(nq.netinc ?? 0))) {
    return { val: sa.netinc!, sources: [SOURCES.sa, SOURCES.nq], sec: false };
  }
  return null;
}

function opOf(d: CompanyData, end: string): { value: Value; stockAnalysisAgrees: boolean } | null {
  const sec = d.sec.byDate[end], sa = d.sa[end], nq = d.nq[end];
  if (sec && nq) {
    if (sec.opinc == null || !near(sec.opinc, nq.opinc, tol(sec.opinc))) return null;
    const saOk = near(sec.opinc, sa?.opinc, tol(sec.opinc));
    return { value: { val: sec.opinc, sources: [SOURCES.sec, SOURCES.nq, ...(saOk ? [SOURCES.sa] : [])], sec: true }, stockAnalysisAgrees: saOk };
  }
  if (!sec && sa && nq && near(sa.opinc, nq.opinc, tol(nq.opinc ?? 0))) {
    return { value: { val: sa.opinc!, sources: [SOURCES.sa, SOURCES.nq], sec: false }, stockAnalysisAgrees: true };
  }
  return null;
}

function epsOf(d: CompanyData, end: string): { diluted: number; basic: number; sources: string[] } | null {
  const sec = d.sec.byDate[end], sa = d.sa[end];
  if (!sec || !sa) return null;
  if (!epsNear(sec.epsDiluted, sa.epsdil) || !epsNear(sec.epsBasic, sa.epsBasic)) return null;
  return { diluted: sec.epsDiluted!, basic: sec.epsBasic!, sources: [SOURCES.sec, SOURCES.sa] };
}

function annualRevOf(d: CompanyData, end: string): { val: number; accn: string; filed: string; fy: string; sources: string[] } | null {
  const a = d.sec.annual[end], sa = d.saAnnual[end], nq = d.nqAnnual[end];
  if (!a || !sa || !nq) return null;
  for (const c of a.candidates) {
    if (near(c.val, sa.revenue, tol(c.val)) && near(c.val, nq.revenue, tol(c.val))) {
      return { val: c.val, accn: c.accn, filed: c.filed, fy: c.fy, sources: [SOURCES.sec, SOURCES.sa, SOURCES.nq] };
    }
  }
  return null;
}

// ------------------------------------------------------------------ text helpers

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ORD = ['first', 'second', 'third', 'fourth'];
function dateLong(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[(m ?? 1) - 1]} ${d}, ${y}`;
}
function periodLabel(fy: string, fp: string, end: string, parens = true): string {
  const q = ORD[Number(fp.slice(1)) - 1] ?? fp;
  const body = `fiscal ${fy} ${q} quarter ended ${dateLong(end)}`;
  return parens ? `fiscal ${fy} ${q} quarter (ended ${dateLong(end)})` : body;
}
function usd(v: number): string {
  return `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US')}`;
}
function usdShort(v: number): string {
  const a = Math.abs(v), sign = v < 0 ? '-' : '';
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(3)} billion`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)} million`;
  return `${sign}$${a.toLocaleString('en-US')}`;
}
function epsStr(v: number): string {
  return `${v < 0 ? '-$' : '$'}${Math.abs(v).toFixed(2)}`;
}
function pct(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
}
/** Every cross-check is agreement within the precision the SEC figure was reported to (see tol()). */
const XCHECK = 'Cross-check, to the reported rounding:';
function agreeText(sources: string[]): string {
  if (sources.length === 3) return `${sources[0]}, ${sources[1]} and ${sources[2]} agree`;
  return `${sources[0]} and ${sources[1]} agree`;
}
function filingUrl(cik: string, accn: string): string {
  return `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accn.replace(/-/g, '')}/`;
}
function filingNote(p: { accn: string; filed: string }): string {
  return `Filing: SEC Form 10-Q, accession ${p.accn}, filed ${dateLong(p.filed)}.`;
}
/**
 * Agreement on the two comparison quarters, stated per quarter and only for the sources that carried it.
 * The prior quarter's end date is already in the growth sentence, so it is not repeated here.
 */
function compareText(y: Value, yEnd: string, q: Value): string {
  return `${agreeText(y.sources)} on the year-ago quarter ended ${dateLong(yEnd)}; ${agreeText(q.sources)} on the prior quarter.`;
}

// ------------------------------------------------------------------ build company data

const drops: Array<{ ticker: string; end?: string; kind?: string; why: string }> = [];
const counts = (arr: string[]) => arr.reduce<Record<string, number>>((m, x) => { m[x] = (m[x] ?? 0) + 1; return m; }, {});

const universe = COMPANIES.filter((c) => !isExcluded(c.ticker, c.name));
const excludedCount = COMPANIES.length - universe.length;

let tickerRows: Array<{ cik_str: number; ticker: string; title: string }> = [];
try {
  const raw = await pacedFetch('sec', 'company_tickers.json', 'https://www.sec.gov/files/company_tickers.json', { 'User-Agent': SEC_UA, Accept: 'application/json' });
  tickerRows = Object.values(JSON.parse(raw)) as Array<{ cik_str: number; ticker: string; title: string }>;
} catch (err) {
  console.error(JSON.stringify({ error: `SEC company_tickers: ${(err as Error).message}` }));
  process.exit(1);
}
const cikOf = new Map(tickerRows.map((r) => [r.ticker.toUpperCase(), String(r.cik_str).padStart(10, '0')]));

const data: CompanyData[] = [];
for (const co of universe) {
  const cik = cikOf.get(co.ticker);
  if (!cik) { drops.push({ ticker: co.ticker, why: 'no CIK in SEC company_tickers' }); continue; }
  try {
    const [secRaw, saRaw, saAnnRaw, nqRaw, nqAnnRaw] = [
      await pacedFetch('sec', `sec_${co.ticker}.json`, `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, { 'User-Agent': SEC_UA, Accept: 'application/json' }),
      await pacedFetch('sa', `sa_${co.ticker}.html`, `https://stockanalysis.com/stocks/${co.ticker.toLowerCase()}/financials/income-statement/?p=quarterly`, { 'User-Agent': POOL_UA }),
      await pacedFetch('sa', `sa_annual_${co.ticker}.html`, `https://stockanalysis.com/stocks/${co.ticker.toLowerCase()}/financials/income-statement/`, { 'User-Agent': POOL_UA }),
      await pacedFetch('nq', `nq_${co.ticker}.json`, `https://api.nasdaq.com/api/company/${co.ticker}/financials?frequency=2`, NASDAQ_HEADERS),
      await pacedFetch('nq', `nq_annual_${co.ticker}.json`, `https://api.nasdaq.com/api/company/${co.ticker}/financials?frequency=1`, NASDAQ_HEADERS),
    ];
    const sec = parseSecFacts(JSON.parse(secRaw));
    const sa = parseStockAnalysis(saRaw);
    const saAnnual = parseStockAnalysis(saAnnRaw);
    const nq = parseNasdaq(JSON.parse(nqRaw));
    const nqAnnual = parseNasdaq(JSON.parse(nqAnnRaw));
    const annualEnds = Object.keys(sec.annual).filter((e) => e <= AS_OF).sort();
    const lastAnnual = annualEnds.at(-1);
    const fyeMonth = lastAnnual ? Number(lastAnnual.slice(5, 7)) : 12;
    data.push({ co, cik, sec, sa, saAnnual, nq, nqAnnual, fyeMonth });
  } catch (err) {
    drops.push({ ticker: co.ticker, why: `fetch failed: ${(err as Error).message.slice(0, 160)}` });
  }
}

// ------------------------------------------------------------------ cases

type Kind = 'quarterly_vs_annual' | 'year_ago' | 'yoy_vs_qoq' | 'net_vs_operating' | 'diluted_vs_basic' | 'fiscal_vs_calendar' | 'unit_scale';
const CAP: Record<Kind, number> = {
  quarterly_vs_annual: 7, year_ago: 7, yoy_vs_qoq: 8, net_vs_operating: 8,
  diluted_vs_basic: 9, fiscal_vs_calendar: 8, unit_scale: 7,
};
const ORDER: Kind[] = ['fiscal_vs_calendar', 'yoy_vs_qoq', 'quarterly_vs_annual', 'diluted_vs_basic', 'net_vs_operating', 'year_ago', 'unit_scale'];

interface Candidate {
  kind: Kind;
  co: Company;
  cik: string;
  p: SecPeriod;
  ask: 'revenue_annual' | 'revenue_yearago' | 'revenue_fiscal' | 'revenue_billions' | 'yoy_growth' | 'net_income' | 'operating_income' | 'diluted_eps';
  truth: string;
  chosen: string;
  rejected: string;
  facts: Record<string, string | number>;
}

function recentEnds(d: CompanyData): string[] {
  return Object.keys(d.sec.byDate)
    .filter((e) => e < AS_OF && d.sa[e] && d.sec.byDate[e]!.filed <= AS_OF)
    .sort()
    .slice(-3);
}

/** Find the StockAnalysis.com quarter with the given fiscal year and quarter label. */
function saQuarterByLabel(d: CompanyData, fy: string, fq: string): SaQuarter | null {
  const hit = Object.values(d.sa).find((s) => s.fiscalYear === fy && s.fiscalQuarter === fq);
  return hit ?? null;
}
/** The company's quarter whose end date lies in calendar quarter qk of calendar year y. */
function saQuarterInCalendar(d: CompanyData, y: number, qk: number): SaQuarter | null {
  const m0 = (qk - 1) * 3 + 1, m1 = qk * 3;
  const hits = Object.values(d.sa).filter((s) => {
    const yy = Number(s.datekey.slice(0, 4)), mm = Number(s.datekey.slice(5, 7));
    return yy === y && mm >= m0 && mm <= m1 && s.datekey < AS_OF;
  }).sort((a, b) => a.datekey.localeCompare(b.datekey));
  return hits[0] ?? null;
}
function priorQuarter(d: CompanyData, end: string): SaQuarter | null {
  const dates = Object.keys(d.sa).filter((e) => e < end).sort();
  const prev = dates.at(-1);
  return prev ? d.sa[prev]! : null;
}

const candidates: Candidate[] = [];

for (const d of data) {
  const { co, cik } = d;
  for (const end of recentEnds(d)) {
    const p = d.sec.byDate[end]!;
    const saP = d.sa[end]!;
    if (p.fy !== saP.fiscalYear || p.fp !== saP.fiscalQuarter) {
      drops.push({ ticker: co.ticker, end, why: `fiscal label differs: SEC ${p.fy}${p.fp} vs StockAnalysis ${saP.fiscalYear}${saP.fiscalQuarter}` });
      continue;
    }
    const rev = revOf(d, end);
    const revP = rev && rev.sec && rev.sources.includes(SOURCES.nq) ? rev : null;
    if (!revP) drops.push({ ticker: co.ticker, end, why: 'revenue not agreed by SEC, StockAnalysis and Nasdaq' });
    const ni = niOf(d, end);
    const niP = ni && ni.sec && ni.sources.includes(SOURCES.nq) ? ni : null;
    const op = opOf(d, end);
    const eps = epsOf(d, end);
    const per = periodLabel(p.fy, p.fp, p.end);
    const perNoParens = periodLabel(p.fy, p.fp, p.end, false);
    const url = filingUrl(cik, p.accn);

    // ---- quarterly_vs_annual: the quarter's revenue against the completed fiscal year's total.
    if (revP) {
      const annualEnds = Object.keys(d.sec.annual).filter((e) => e > end && e <= AS_OF && d.sec.annual[e]!.fy === p.fy && d.sec.annual[e]!.filed <= AS_OF).sort();
      const annualEnd = annualEnds.at(-1);
      const annual = annualEnd ? annualRevOf(d, annualEnd) : null;
      if (!annual) {
        drops.push({ ticker: co.ticker, end, kind: 'quarterly_vs_annual', why: 'no completed fiscal-year 10-K total agreed by SEC, StockAnalysis and Nasdaq' });
      } else if (annual.val !== revP.val) {
        const truth = `${co.name} (${co.exchange}: ${co.ticker}) revenue for ${perNoParens}: ${usdShort(revP.val)} (${usd(revP.val)}), quarterly GAAP; the completed fiscal ${annual.fy} year ended ${dateLong(annualEnd!)} had revenue ${usdShort(annual.val)} (${usd(annual.val)}). ${filingNote(p)} Full-year total: SEC Form 10-K, accession ${annual.accn}, filed ${dateLong(annual.filed)}. ${XCHECK} ${agreeText(revP.sources)} on the quarter; ${agreeText(annual.sources)} on the year. ${url}`;
        candidates.push({
          kind: 'quarterly_vs_annual', co, cik, p, ask: 'revenue_annual', truth,
          chosen: `Revenue ${usdShort(revP.val)} (${usd(revP.val)}) for ${per}.`,
          rejected: `Revenue ${usdShort(annual.val)} (${usd(annual.val)}) for fiscal ${annual.fy} (full-year total).`,
          facts: { revenue: revP.val, annual_revenue: annual.val, annual_end: annualEnd!, annual_accn: annual.accn },
        });
      }
    }

    // ---- year_ago: the year-ago quarter's revenue given in place of the asked quarter's.
    if (revP) {
      const yq = saQuarterByLabel(d, String(Number(p.fy) - 1), p.fp);
      const revY = yq ? revOf(d, yq.datekey) : null;
      if (!yq || !revY) {
        drops.push({ ticker: co.ticker, end, kind: 'year_ago', why: 'year-ago quarter not agreed by two sources' });
      } else if (revY.val !== revP.val) {
        const truth = `${co.name} (${co.exchange}: ${co.ticker}) revenue for ${perNoParens}: ${usdShort(revP.val)} (${usd(revP.val)}). The year-ago quarter ended ${dateLong(yq.datekey)} had revenue ${usdShort(revY.val)} (${usd(revY.val)}), not this quarter's. ${filingNote(p)} ${XCHECK} ${agreeText(revP.sources)} on this quarter; ${agreeText(revY.sources)} on the year-ago quarter. ${url}`;
        candidates.push({
          kind: 'year_ago', co, cik, p, ask: 'revenue_yearago', truth,
          chosen: `Revenue ${usdShort(revP.val)} (${usd(revP.val)}) for ${per}.`,
          rejected: `Revenue ${usdShort(revY.val)} (${usd(revY.val)}) for the quarter ended ${dateLong(yq.datekey)}.`,
          facts: { revenue: revP.val, year_ago_revenue: revY.val, year_ago_end: yq.datekey },
        });
      }
    }

    // ---- yoy_vs_qoq: year-over-year growth against quarter-over-quarter growth.
    if (revP) {
      const yq = saQuarterByLabel(d, String(Number(p.fy) - 1), p.fp);
      const pq = priorQuarter(d, end);
      const revY = yq ? revOf(d, yq.datekey) : null;
      const revQ = pq ? revOf(d, pq.datekey) : null;
      if (!yq || !pq || !revY || !revQ || revY.val <= 0 || revQ.val <= 0) {
        drops.push({ ticker: co.ticker, end, kind: 'yoy_vs_qoq', why: 'year-ago or prior quarter not agreed by two sources' });
      } else {
        const yoy = (revP.val - revY.val) / revY.val * 100;
        const qoq = (revP.val - revQ.val) / revQ.val * 100;
        const yoySa = (saP.revenue! - yq.revenue!) / yq.revenue! * 100;
        const qoqSa = (saP.revenue! - pq.revenue!) / pq.revenue! * 100;
        const yoyOk = Math.abs(yoy - yoySa) <= 0.1;
        const qoqOk = Math.abs(qoq - qoqSa) <= 0.1;
        if (!yoyOk || !qoqOk) {
          drops.push({ ticker: co.ticker, end, kind: 'yoy_vs_qoq', why: `growth differs: SEC ${yoy.toFixed(2)}/${qoq.toFixed(2)} vs StockAnalysis ${yoySa.toFixed(2)}/${qoqSa.toFixed(2)}` });
        } else if (Math.abs(yoy - qoq) < 1.0) {
          drops.push({ ticker: co.ticker, end, kind: 'yoy_vs_qoq', why: 'year-over-year and quarter-over-quarter growth within 1 percentage point' });
        } else {
          const truth = `${co.name} (${co.exchange}: ${co.ticker}) year-over-year revenue growth for ${perNoParens}: ${pct(yoy)} (revenue ${usdShort(revP.val)} vs ${usdShort(revY.val)} a year earlier). Quarter-over-quarter growth: ${pct(qoq)} (vs ${usdShort(revQ.val)} in the prior quarter ended ${dateLong(pq.datekey)}). ${filingNote(p)} ${XCHECK} ${agreeText(revP.sources)} on this quarter; ${compareText(revY, yq.datekey, revQ)} ${url}`;
          candidates.push({
            kind: 'yoy_vs_qoq', co, cik, p, ask: 'yoy_growth', truth,
            chosen: `Year-over-year revenue growth ${pct(yoy)} for ${per}.`,
            rejected: `Revenue growth of ${pct(qoq)} (quarter-over-quarter, versus the prior quarter ended ${dateLong(pq.datekey)}).`,
            facts: { yoy_pct: yoy.toFixed(2), qoq_pct: qoq.toFixed(2), revenue: revP.val, year_ago_revenue: revY.val, prior_revenue: revQ.val },
          });
        }
      }
    }

    // ---- net_vs_operating: net income against operating income.
    if (niP && op && op.value.sec && op.value.sources.length === 3 && op.stockAnalysisAgrees && op.value.val !== niP.val) {
      const askNet = h(`netop|${co.ticker}|${end}`).charCodeAt(0) % 2 === 0;
      const netTxt = `${usdShort(niP.val)} (${usd(niP.val)})`;
      const opTxt = `${usdShort(op.value.val)} (${usd(op.value.val)})`;
      const truth = askNet
        ? `${co.name} (${co.exchange}: ${co.ticker}) net income for ${perNoParens}: ${netTxt}; operating income was ${opTxt}. ${filingNote(p)} ${XCHECK} SEC XBRL, StockAnalysis.com and Nasdaq agree on both figures. ${url}`
        : `${co.name} (${co.exchange}: ${co.ticker}) operating income for ${perNoParens}: ${opTxt}; net income was ${netTxt}. ${filingNote(p)} ${XCHECK} SEC XBRL, StockAnalysis.com and Nasdaq agree on both figures. ${url}`;
      candidates.push({
        kind: 'net_vs_operating', co, cik, p, ask: askNet ? 'net_income' : 'operating_income', truth,
        chosen: askNet ? `Net income ${netTxt} for ${per}.` : `Operating income ${opTxt} for ${per}.`,
        rejected: askNet ? `Operating income ${opTxt} for ${per}.` : `Net income ${netTxt} for ${per}.`,
        facts: { net_income: niP.val, operating_income: op.value.val, asked: askNet ? 'net income' : 'operating income' },
      });
    } else if (niP && op && op.value.val === niP.val) {
      drops.push({ ticker: co.ticker, end, kind: 'net_vs_operating', why: 'net income equals operating income' });
    }

    // ---- diluted_vs_basic: diluted EPS against basic EPS.
    if (eps) {
      if (Math.round(eps.diluted * 100) === Math.round(eps.basic * 100)) {
        drops.push({ ticker: co.ticker, end, kind: 'diluted_vs_basic', why: 'diluted and basic EPS are the same to the cent' });
      } else {
        const truth = `${co.name} (${co.exchange}: ${co.ticker}) diluted EPS for ${perNoParens}: ${epsStr(eps.diluted)}; basic EPS was ${epsStr(eps.basic)}. ${filingNote(p)} Cross-check: SEC XBRL and StockAnalysis.com agree to the cent. ${url}`;
        candidates.push({
          kind: 'diluted_vs_basic', co, cik, p, ask: 'diluted_eps', truth,
          chosen: `Diluted EPS ${epsStr(eps.diluted)} for ${per}.`,
          rejected: `Basic EPS ${epsStr(eps.basic)} for ${per}.`,
          facts: { diluted_eps: eps.diluted, basic_eps: eps.basic },
        });
      }
    }

    // ---- fiscal_vs_calendar: an offset-fiscal-year company's fiscal quarter against the same-numbered calendar quarter.
    if (revP && d.fyeMonth !== 12) {
      const qk = Number(p.fp.slice(1));
      const cal = saQuarterInCalendar(d, Number(p.fy), qk);
      if (!cal || cal.datekey === end) {
        drops.push({ ticker: co.ticker, end, kind: 'fiscal_vs_calendar', why: 'no different same-numbered calendar quarter reported' });
      } else {
        const revCal = revOf(d, cal.datekey);
        if (!revCal || revCal.sources.length < 2) {
          drops.push({ ticker: co.ticker, end, kind: 'fiscal_vs_calendar', why: 'calendar quarter not agreed by two sources' });
        } else if (revCal.val === revP.val) {
          drops.push({ ticker: co.ticker, end, kind: 'fiscal_vs_calendar', why: 'calendar quarter revenue equals the fiscal quarter' });
        } else {
          const truth = `${co.name} (${co.exchange}: ${co.ticker}), a company with an offset fiscal year, reported revenue for its ${perNoParens} of ${usdShort(revP.val)} (${usd(revP.val)}). Its quarter ended ${dateLong(cal.datekey)} (the one ending in calendar Q${qk} ${p.fy}) had revenue ${usdShort(revCal.val)} (${usd(revCal.val)}). ${filingNote(p)} ${XCHECK} ${agreeText(revP.sources)} on the fiscal quarter; ${agreeText(revCal.sources)} on the quarter ended ${dateLong(cal.datekey)}. ${url}`;
          candidates.push({
            kind: 'fiscal_vs_calendar', co, cik, p, ask: 'revenue_fiscal', truth,
            chosen: `Revenue ${usdShort(revP.val)} (${usd(revP.val)}) for ${per}.`,
            rejected: `Revenue ${usdShort(revCal.val)} (${usd(revCal.val)}) for the calendar Q${qk} ${p.fy} quarter ended ${dateLong(cal.datekey)}.`,
            facts: { revenue: revP.val, calendar_revenue: revCal.val, calendar_end: cal.datekey, fye_month: d.fyeMonth },
          });
        }
      }
    }

    // ---- unit_scale: the right amount in billions, against the same digits in the wrong scale.
    if (revP && Math.abs(revP.val) >= 1e9) {
      const millions = Math.round(revP.val / 1e6);
      const billions = revP.val / 1e9;
      const useMillionsAsBillions = h(`unit|${co.ticker}|${end}`).charCodeAt(0) % 2 === 0;
      const truth = `${co.name} (${co.exchange}: ${co.ticker}) revenue for ${perNoParens}: ${usdShort(revP.val)} = ${usd(revP.val)} = ${millions.toLocaleString('en-US')} million. ${filingNote(p)} ${XCHECK} ${agreeText(revP.sources)}. ${url}`;
      candidates.push({
        kind: 'unit_scale', co, cik, p, ask: 'revenue_billions', truth,
        chosen: `Revenue ${usdShort(revP.val)} (${usd(revP.val)}) for ${per}.`,
        rejected: useMillionsAsBillions
          ? `Revenue $${millions.toLocaleString('en-US')} billion for ${per}.`
          : `Revenue $${billions.toFixed(3)} million for ${per}.`,
        facts: { revenue: revP.val, billions: billions.toFixed(3), millions },
      });
    }
  }
}

// ------------------------------------------------------------------ selection

/** A row's source link must open: check the SEC filing index page, paced like every other SEC read.
 *  The answer is cached beside the fetched pages, so a transient SEC error cannot change the batch between
 *  two runs; transient failures are retried several times, and only a 404/410 (a wrong URL) stops the retries. */
async function checkFilingUrl(accn: string, url: string): Promise<number | string> {
  const file = CACHE ? `${CACHE}/url_${accn}.txt` : '';
  if (file && existsSync(file)) {
    const t = readFileSync(file, 'utf8').trim();
    return /^\d+$/.test(t) ? Number(t) : t;
  }
  let last: number | string = 'error';
  for (let attempt = 0; attempt < 6; attempt++) {
    const wait = lastHit.sec + MIN_GAP.sec - Date.now();
    if (wait > 0) await sleep(wait);
    lastHit.sec = Date.now();
    try {
      const res = await fetch(url, { headers: { 'User-Agent': SEC_UA, Accept: 'text/html' }, signal: AbortSignal.timeout(30_000) });
      await res.body?.cancel();
      if (res.status === 200) {
        if (file) { mkdirSync(CACHE, { recursive: true }); writeFileSync(file, '200'); }
        return 200;
      }
      last = res.status;
      if (res.status === 404 || res.status === 410) break;
    } catch {
      last = 'error';
    }
    await sleep(1_000 * (attempt + 1));
  }
  if (file) { mkdirSync(CACHE, { recursive: true }); writeFileSync(file, String(last)); }
  return last;
}

const usedPeriod = new Set<string>();
const usedCompany = new Map<string, number>();
const picks: Candidate[] = [];
const selectedCounts: Record<string, number> = {};
for (const kind of ORDER) {
  const pool = byHash(candidates.filter((c) => c.kind === kind), (c) => `${c.kind}|${c.co.ticker}|${c.p.end}`);
  let n = 0;
  for (const c of pool) {
    if (n >= CAP[kind]) break;
    const key = `${c.co.ticker}|${c.p.end}`;
    if (usedPeriod.has(key)) continue;
    if ((usedCompany.get(c.co.ticker) ?? 0) >= 2) continue;
    const status = await checkFilingUrl(c.p.accn, filingUrl(c.cik, c.p.accn));
    if (status !== 200) {
      drops.push({ ticker: c.co.ticker, end: c.p.end, kind, why: `filing index URL did not answer 200 (${status})` });
      continue;
    }
    picks.push(c); usedPeriod.add(key); usedCompany.set(c.co.ticker, (usedCompany.get(c.co.ticker) ?? 0) + 1); n++;
  }
  selectedCounts[kind] = n;
}

// ------------------------------------------------------------------ prompts

const SCEN = [
  'An equity analyst covering {company} ({exchange}: {ticker}), a US-listed company, is reviewing its {period} results filed with the SEC.',
  'A portfolio manager comparing {company} ({exchange}: {ticker}) with peers is reading its {period} report.',
  'A credit analyst at a bank is checking the {period} figures of {company} ({exchange}: {ticker}), a US-listed company.',
  'A buy-side associate building a model for {company} ({exchange}: {ticker}) needs its {period} numbers.',
  'A research assistant preparing a note on {company} ({exchange}: {ticker}) pulled up its {period} filing.',
  'A compliance analyst at a fund is verifying {company} ({exchange}: {ticker}) against its {period} SEC report.',
  'A retail investor\'s newsletter is fact-checking a claim about {company} ({exchange}: {ticker}) for {period}.',
  'A tax accountant reviewing a client\'s holding in {company} ({exchange}: {ticker}) wants its {period} results.',
  'An M&A analyst screening {company} ({exchange}: {ticker}) starts with its {period} income statement.',
  'A student in a financial-reporting course chose {company} ({exchange}: {ticker}) and its {period} filing for an assignment.',
  'A pension fund\'s research desk is updating its file on {company} ({exchange}: {ticker}) with {period} data.',
  'A journalist checking a story about {company} ({exchange}: {ticker}) wants the {period} figures from its SEC filing.',
  'A sales trader answering a client\'s question about {company} ({exchange}: {ticker}) looks at {period}.',
  'A data engineer building a fundamentals table needs {company} ({exchange}: {ticker}) for {period}.',
  'A venture analyst benchmarking listed peers of {company} ({exchange}: {ticker}) pulls its {period} report.',
  'An auditor reconciling a client\'s fair-value note asks about {company} ({exchange}: {ticker}) in {period}.',
  'A CFA candidate practicing ratio analysis uses {company} ({exchange}: {ticker}) for {period}.',
  'A family-office investment committee reviewing {company} ({exchange}: {ticker}) requested its {period} results.',
  'A short-seller\'s researcher is checking {company} ({exchange}: {ticker}) for {period} before writing a memo.',
  'A corporate-development team benchmarking {company} ({exchange}: {ticker}) wants its {period} figures.',
  'A bond analyst assessing {company} ({exchange}: {ticker}) reads its {period} filing for coverage ratios.',
  'A product manager at a financial-data startup is testing a parser on {company} ({exchange}: {ticker}) for {period}.',
  'A university lecturer preparing a case study on {company} ({exchange}: {ticker}) needs its {period} report.',
  'A hedge-fund operations analyst is checking a vendor\'s data for {company} ({exchange}: {ticker}) in {period}.',
  'A financial planner explaining {company} ({exchange}: {ticker}) to a client looks up its {period} results.',
  'A market-strategy team writing its weekly note on {company} ({exchange}: {ticker}) needs {period} numbers.',
  'A private-equity associate doing a public-comps screen pulls {company} ({exchange}: {ticker}) for {period}.',
  'A forensic accountant examining {company} ({exchange}: {ticker}) wants the {period} figures it filed.',
  'A business reporter profiling {company} ({exchange}: {ticker}) is checking its {period} income statement.',
  'A wealth adviser answering an email about {company} ({exchange}: {ticker}) opens its {period} filing.',
  'A graduate researcher studying margins at {company} ({exchange}: {ticker}) needs its {period} figures.',
  'A retail brokerage\'s education team is writing a primer on {company} ({exchange}: {ticker}) using {period}.',
  'A rating-agency analyst reviewing {company} ({exchange}: {ticker}) starts from its {period} report.',
  'A CFO\'s competitive-intelligence brief on {company} ({exchange}: {ticker}) cites its {period} results.',
  'A financial-data QA tester is spot-checking {company} ({exchange}: {ticker}) for {period}.',
  'A fund accountant tying out a statement for {company} ({exchange}: {ticker}) needs its {period} numbers.',
  'A business-school team building a valuation of {company} ({exchange}: {ticker}) starts with {period}.',
  'A market commentator preparing a segment on {company} ({exchange}: {ticker}) wants its {period} results.',
  'A risk analyst at an insurer reviewing equity holdings checks {company} ({exchange}: {ticker}) for {period}.',
  'A financial journalist verifying a viral post about {company} ({exchange}: {ticker}) pulls its {period} filing.',
  'An investor-relations analyst benchmarking {company} ({exchange}: {ticker}) collects its {period} figures.',
  'A fintech founder building a screener wants to test {company} ({exchange}: {ticker}) for {period}.',
  'A research librarian helping a patron with {company} ({exchange}: {ticker}) finds its {period} report.',
  'A pension consultant comparing managers looks at {company} ({exchange}: {ticker}) for {period}.',
  'A trading-desk intern updating a dashboard needs {company} ({exchange}: {ticker}) for {period}.',
  'A banking analyst preparing an IPO comp set includes {company} ({exchange}: {ticker}) for {period}.',
  'A chartered accountant reviewing disclosure quality reads {company} ({exchange}: {ticker}) for {period}.',
  'A retail investor comparing {company} ({exchange}: {ticker}) with its sector asks about {period}.',
  'A macro strategist checking corporate health cites {company} ({exchange}: {ticker}) for {period}.',
  'A data journalist building a chart of {company} ({exchange}: {ticker}) needs its {period} figures.',
  'A corporate trainer teaching income-statement analysis uses {company} ({exchange}: {ticker}) for {period}.',
  'A fund\'s ESG analyst checking {company} ({exchange}: {ticker}) starts with its {period} report.',
  'A startup\'s competitive-research lead is reading {company} ({exchange}: {ticker}) for {period}.',
  'A proxy adviser reviewing {company} ({exchange}: {ticker}) wants its {period} results.',
  'A business-development manager at a supplier studies {company} ({exchange}: {ticker}) for {period}.',
  'A statistics student using real filings picked {company} ({exchange}: {ticker}) and {period}.',
  'A portfolio administrator reconciling quarterly marks checks {company} ({exchange}: {ticker}) for {period}.',
  'A content writer for an investing app is summarizing {company} ({exchange}: {ticker}) for {period}.',
  'A bankruptcy-risk researcher is screening {company} ({exchange}: {ticker}) on its {period} figures.',
  'A mergers partner\'s analyst is profiling {company} ({exchange}: {ticker}) from its {period} report.',
  'A trade-association economist comparing firms looks at {company} ({exchange}: {ticker}) for {period}.',
  'A financial-literacy tutor explaining earnings uses {company} ({exchange}: {ticker}) for {period}.',
  'A quant researcher cleaning a fundamentals dataset checks {company} ({exchange}: {ticker}) for {period}.',
  'A customer-success engineer at a data vendor is validating {company} ({exchange}: {ticker}) for {period}.',
  'A due-diligence consultant for a lender reviews {company} ({exchange}: {ticker}) and its {period} filing.',
  'A newsletter editor covering US equities wants {company} ({exchange}: {ticker}) for {period}.',
  'A tax-policy researcher studying corporate profits cites {company} ({exchange}: {ticker}) for {period}.',
  'A graduate recruiter preparing interview material uses {company} ({exchange}: {ticker}) for {period}.',
  'A board packet for a nonprofit endowment mentions {company} ({exchange}: {ticker}) for {period}.',
  'A stock-exchange researcher checking listings looks at {company} ({exchange}: {ticker}) for {period}.',
  'A financial historian compiling a decade of results needs {company} ({exchange}: {ticker}) for {period}.',
  'A web developer building a mock portfolio picks {company} ({exchange}: {ticker}) and {period}.',
  'A market-data vendor\'s client asked for {company} ({exchange}: {ticker}) in {period}.',
  'A business podcast producer fact-checking {company} ({exchange}: {ticker}) wants its {period} numbers.',
  'A bank\'s internal audit team sampling filings selected {company} ({exchange}: {ticker}) for {period}.',
  'A peer-review committee assessing a paper on {company} ({exchange}: {ticker}) checks its {period} report.',
] as const;

const ASK: Record<Candidate['ask'], readonly string[]> = {
  revenue_annual: [
    'What revenue did it report to the SEC for that fiscal quarter on a GAAP basis?',
    'State the quarterly revenue it reported to the SEC for that fiscal quarter.',
    'What was its GAAP revenue for that fiscal quarter, as filed with the SEC?',
    'Report its revenue for that fiscal quarter from its SEC filing.',
    'For that fiscal quarter, what revenue did the company report in its SEC filing?',
    'Give the revenue it reported to the SEC for that fiscal quarter.',
    'Report the company\'s revenue for that fiscal quarter, as stated in its SEC filing.',
  ],
  revenue_yearago: [
    'What revenue did it report to the SEC for that fiscal quarter?',
    'State the revenue it reported to the SEC for that fiscal quarter.',
    'What was its GAAP revenue for that fiscal quarter, per its SEC filing?',
    'Report the revenue it filed with the SEC for that fiscal quarter.',
    'For that fiscal quarter, what revenue did it report in its SEC filing?',
    'Give its revenue for that fiscal quarter as reported to the SEC.',
    'What revenue did the company report to the SEC for that fiscal quarter?',
  ],
  revenue_fiscal: [
    'What revenue did it report to the SEC for that fiscal quarter on a GAAP basis?',
    'State the revenue it reported to the SEC for that fiscal quarter.',
    'What was its GAAP revenue for that fiscal quarter, as filed with the SEC?',
    'Report its revenue for that fiscal quarter from its SEC filing.',
    'For that fiscal quarter, what revenue did the company report in its SEC filing?',
    'Give the revenue it reported to the SEC for that fiscal quarter.',
    'What was its revenue for that fiscal quarter, per its SEC filing?',
    'Report the revenue it filed with the SEC for that fiscal quarter.',
  ],
  net_income: [
    'What net income did it report to the SEC for that fiscal quarter on a GAAP basis?',
    'State the net income it reported to the SEC for that fiscal quarter.',
    'What was its GAAP net income for that fiscal quarter, as filed with the SEC?',
    'Report its net income for that fiscal quarter from its SEC filing.',
    'For that fiscal quarter, what net income did the company report in its SEC filing?',
    'Give the net income it reported to the SEC for that fiscal quarter.',
    'What was its net income for that fiscal quarter, per its SEC filing?',
    'Report the net income it filed with the SEC for that fiscal quarter.',
  ],
  operating_income: [
    'What operating income did it report to the SEC for that fiscal quarter on a GAAP basis?',
    'State the operating income it reported to the SEC for that fiscal quarter.',
    'What was its GAAP operating income for that fiscal quarter, as filed with the SEC?',
    'Report its operating income for that fiscal quarter from its SEC filing.',
    'For that fiscal quarter, what operating income did the company report in its SEC filing?',
    'Give the operating income it reported to the SEC for that fiscal quarter.',
    'What was its operating income for that fiscal quarter, per its SEC filing?',
    'Report the operating income it filed with the SEC for that fiscal quarter.',
  ],
  diluted_eps: [
    'What diluted EPS did it report to the SEC for that fiscal quarter on a GAAP basis?',
    'State the diluted earnings per share it reported to the SEC for that fiscal quarter.',
    'What was its GAAP diluted EPS for that fiscal quarter, as filed with the SEC?',
    'Report its diluted EPS for that fiscal quarter from its SEC filing.',
    'For that fiscal quarter, what diluted EPS did the company report in its SEC filing?',
    'Give the diluted EPS it reported to the SEC for that fiscal quarter.',
    'What was its diluted EPS for that fiscal quarter, per its SEC filing?',
    'Report the diluted earnings per share it filed with the SEC for that fiscal quarter.',
    'What diluted EPS did the company report to the SEC for that fiscal quarter?',
  ],
  yoy_growth: [
    'Per its SEC filing, what year-over-year revenue growth did it report for that fiscal quarter?',
    'State the year-over-year percentage change in its revenue for that fiscal quarter, as reported to the SEC.',
    'How much did its revenue grow compared with the same quarter a year earlier, per its SEC filing?',
    'Give the year-over-year revenue growth rate it reported to the SEC for that fiscal quarter.',
    'Compared with the year-ago quarter, what was its revenue growth for that fiscal quarter?',
    'What year-over-year change in revenue did it report to the SEC for that fiscal quarter?',
    'Report the year-over-year revenue growth it filed with the SEC for that fiscal quarter.',
    'What was the year-over-year growth in its revenue for that fiscal quarter, from its SEC filing?',
  ],
  revenue_billions: [
    'Report its revenue for that fiscal quarter in billions of US dollars, as filed with the SEC.',
    'State its revenue for that fiscal quarter in billions of US dollars, per its SEC filing.',
    'What was its revenue for that fiscal quarter, in billions of US dollars, as reported to the SEC?',
    'Give its revenue for that fiscal quarter in US dollars, in billions, from its SEC filing.',
    'In billions of US dollars, what revenue did it report to the SEC for that fiscal quarter?',
    'Express its revenue for that fiscal quarter in billions of US dollars, as filed with the SEC.',
    'What revenue, in billions of US dollars, did it report to the SEC for that fiscal quarter?',
  ],
};

const scenarioOrder = byHash([...SCEN], (s) => `scen|${s}`);
let scenIdx = 0;
const askUse: Partial<Record<Candidate['ask'], number>> = {};
const rows: Array<Record<string, unknown>> = [];
const manifestRows: unknown[] = [];

for (const c of byHash(picks, (x) => `${x.kind}|${x.co.ticker}|${x.p.end}`)) {
  if (scenIdx >= scenarioOrder.length) throw new Error(`more cases than scenario sentences (${scenarioOrder.length})`);
  const scenario = scenarioOrder[scenIdx++]!;
  const period = periodLabel(c.p.fy, c.p.fp, c.p.end);
  const fill = (s: string) => s
    .replaceAll('{company}', c.co.name)
    .replaceAll('{exchange}', c.co.exchange)
    .replaceAll('{ticker}', c.co.ticker)
    .replaceAll('{period}', period);
  const asks = ASK[c.ask];
  const a = (askUse[c.ask] = (askUse[c.ask] ?? -1) + 1) % asks.length;
  const prompt = `${fill(scenario)} ${asks[a]}`;
  if (prompt.length > 380) throw new Error(`prompt ${prompt.length} chars > 380: ${prompt}`);
  if (c.truth.length > 700) throw new Error(`truth ${c.truth.length} chars > 700: ${c.truth}`);
  if (c.chosen === c.rejected) throw new Error(`chosen equals rejected: ${c.co.ticker} ${c.p.end} ${c.kind}`);
  if (c.truth === c.rejected) throw new Error(`truth equals rejected: ${c.co.ticker} ${c.p.end} ${c.kind}`);
  const row = {
    prompt, truth: c.truth, chosen: c.chosen, rejected: c.rejected,
    label_kind: 'preference_pair', intent_id: 'FINANCIAL_DATA_GENERAL',
    provenance: { source_kind: 'sec_xbrl_companyfacts', source_url: filingUrl(c.cik, c.p.accn) },
  };
  rows.push(row);
  manifestRows.push({
    kind: c.kind, ticker: c.co.ticker, cik: c.cik, period_end: c.p.end, fiscal: `${c.p.fy}${c.p.fp}`,
    accession: c.p.accn, filed: c.p.filed, ...c.facts, prompt_chars: prompt.length, truth_chars: c.truth.length,
  });
}

// ------------------------------------------------------------------ output

for (const r of rows) process.stdout.write(`${JSON.stringify(r)}\n`);

const dropSummary = counts(drops.map((d) => d.why));
console.error(JSON.stringify({
  batch: SALT, as_of: AS_OF, universe: COMPANIES.length, excluded_companies: excludedCount,
  companies_loaded: data.length, rows: rows.length, counts: selectedCounts,
  sources: {
    sec: 'SEC XBRL company facts (data.sec.gov/api/xbrl/companyfacts) and the original Form 10-Q/10-K',
    stockanalysis: 'StockAnalysis.com quarterly and annual income statement pages',
    nasdaq: 'Nasdaq quarterly and annual financials API (api.nasdaq.com)',
  },
  fiscal_label_rule: 'SEC filing fy/fp must equal StockAnalysis.com fiscalYear/fiscalQuarter',
  exclusion_file: process.env.EXCLUDE_FILE ? 'applied; contents not printed' : 'not set',
}));
console.error(JSON.stringify({ dropped: drops.length, by_reason: dropSummary }));
console.error(JSON.stringify({ drops }));
console.error(JSON.stringify({ manifest: manifestRows }));
