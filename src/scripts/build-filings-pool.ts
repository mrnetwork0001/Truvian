/**
 * Builds evaluation-pool rows for REGULATORY_FILING_MONITOR_GENERAL: how many filings of one kind an
 * issuer made over a CLOSED past period, so the answer cannot drift.
 *   - SEC EDGAR: 10-K, 10-Q, 8-K, Form 4, 20-F, 6-K counted by filing date from the raw
 *     data.sec.gov submissions files (recent block plus every older file overlapping the window);
 *   - UK Companies House: accounts, confirmation statements, officer filings and all filings,
 *     counted from the company's filing-history pages.
 * A case is kept only when (a) no amendment of that form falls in the window, so "how many" has one
 * reading, and (b) the filings miner (src/filings/monitor.ts) returns the same count for the same
 * entity and period. The worse answer is a count produced by a realistic mistake, computed from the
 * same data: counting by report period instead of filing date, counting every form, using the
 * neighbouring period, or assuming one 10-Q per quarter.
 *
 *   BATCH=filings-batch1 npx tsx src/scripts/build-filings-pool.ts > evaluator/pool-registry/filings-batch1.jsonl
 * Manifest and skipped cases on stderr.
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { monitorFilings } from '../filings/monitor.js';
import { companiesHouseById } from '../registry/sources.js';

const SEC_UA = process.env.SEC_USER_AGENT ?? 'Truvian truth API https://truvian.xyz';
const CH = 'https://find-and-update.company-information.service.gov.uk';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const h = (s: string) => createHash('sha256').update(s).digest();

// ------------------------------------------------------------------ periods (all closed, before 2026)

interface Win { from: string; to: string; words: string; miner: string; prev: { from: string; to: string; words: string } }
const year = (y: number): Win => ({ from: `${y}-01-01`, to: `${y}-12-31`, words: `in calendar year ${y}`, miner: String(y), prev: { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, words: String(y - 1) } });
const QS = [['01-01', '03-31'], ['04-01', '06-30'], ['07-01', '09-30'], ['10-01', '12-31']] as const;
const QW = ['January to March', 'April to June', 'July to September', 'October to December'];
const quarter = (y: number, q: 1 | 2 | 3 | 4): Win => {
  const pq = q === 1 ? 4 : q - 1; const py = q === 1 ? y - 1 : y;
  return { from: `${y}-${QS[q - 1]![0]}`, to: `${y}-${QS[q - 1]![1]}`, words: `in Q${q} ${y} (${QW[q - 1]})`, miner: `Q${q} ${y}`, prev: { from: `${py}-${QS[pq - 1]![0]}`, to: `${py}-${QS[pq - 1]![1]}`, words: `Q${pq} ${py}` } };
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const month = (y: number, m: number): Win => {
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); const pm = m === 1 ? 12 : m - 1; const py = m === 1 ? y - 1 : y;
  const plast = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  return { from: `${y}-${String(m).padStart(2, '0')}-01`, to: `${y}-${String(m).padStart(2, '0')}-${last}`, words: `in ${MONTHS[m - 1]} ${y}`, miner: `${MONTHS[m - 1]} ${y}`, prev: { from: `${py}-${String(pm).padStart(2, '0')}-01`, to: `${py}-${String(pm).padStart(2, '0')}-${plast}`, words: `${MONTHS[pm - 1]} ${py}` } };
};
const half2 = (y: number): Win => ({ from: `${y}-07-01`, to: `${y}-12-31`, words: `between 1 July ${y} and 31 December ${y}`, miner: `${y}-07-01 to ${y}-12-31`, prev: { from: `${y}-01-01`, to: `${y}-06-30`, words: `the first half of ${y}` } });

// ------------------------------------------------------------------ cases

type SecForm = '10-K' | '10-Q' | '8-K' | '4' | '20-F' | '6-K';
type ChForm = 'accounts' | 'confirmation' | 'officers' | 'all';
interface SecCase { kind: 'sec'; ticker: string; name: string; form: SecForm; win: Win }
interface ChCase { kind: 'ch'; number: string; name: string; form: ChForm; win: Win }
type Case = SecCase | ChCase;

const SEC: Array<[string, string, SecForm, Win]> = [
  ['TSLA', 'Tesla, Inc.', '8-K', year(2023)],
  ['AAPL', 'Apple Inc.', '8-K', year(2024)],
  ['MSFT', 'Microsoft Corporation', '10-Q', year(2023)],
  ['NVDA', 'NVIDIA Corporation', '4', month(2024, 3)],
  ['AMZN', 'Amazon.com, Inc.', '8-K', quarter(2024, 2)],
  ['META', 'Meta Platforms, Inc.', '10-K', year(2024)],
  ['NFLX', 'Netflix, Inc.', '8-K', year(2022)],
  ['KO', 'The Coca-Cola Company', '10-Q', half2(2023)],
  ['PEP', 'PepsiCo, Inc.', '8-K', quarter(2023, 1)],
  ['JNJ', 'Johnson & Johnson', '4', month(2024, 2)],
  ['PFE', 'Pfizer Inc.', '8-K', year(2023)],
  ['XOM', 'Exxon Mobil Corporation', '10-K', year(2023)],
  ['CVX', 'Chevron Corporation', '8-K', quarter(2024, 4)],
  ['WMT', 'Walmart Inc.', '10-Q', year(2024)],
  ['COST', 'Costco Wholesale Corporation', '8-K', year(2024)],
  ['BA', 'The Boeing Company', '8-K', year(2024)],
  ['CAT', 'Caterpillar Inc.', '4', month(2023, 6)],
  ['INTC', 'Intel Corporation', '8-K', half2(2024)],
  ['CSCO', 'Cisco Systems, Inc.', '10-Q', year(2022)],
  ['ORCL', 'Oracle Corporation', '10-K', year(2022)],
  ['IBM', 'International Business Machines Corporation', '8-K', quarter(2022, 3)],
  ['NKE', 'NIKE, Inc.', '4', month(2024, 7)],
  ['SBUX', 'Starbucks Corporation', '8-K', year(2024)],
  ['MCD', "McDonald's Corporation", '10-Q', half2(2024)],
  ['F', 'Ford Motor Company', '8-K', quarter(2023, 4)],
  ['GM', 'General Motors Company', '4', month(2025, 1)],
  ['DIS', 'The Walt Disney Company', '8-K', year(2023)],
  ['TM', 'Toyota Motor Corporation', '6-K', year(2023)],
  ['SONY', 'Sony Group Corporation', '6-K', quarter(2024, 2)],
  ['SAP', 'SAP SE', '20-F', year(2024)],
  ['ASML', 'ASML Holding N.V.', '6-K', year(2022)],
  ['TSM', 'Taiwan Semiconductor Manufacturing Company Limited', '6-K', quarter(2023, 3)],
  ['NVS', 'Novartis AG', '20-F', year(2023)],
  ['GOOGL', 'Alphabet Inc.', '8-K', year(2023)],
  ['HD', 'The Home Depot, Inc.', '10-Q', year(2023)],
  ['UNH', 'UnitedHealth Group Incorporated', '8-K', quarter(2024, 1)],
  ['V', 'Visa Inc.', '4', month(2024, 11)],
  ['ADBE', 'Adobe Inc.', '8-K', year(2022)],
  ['AMD', 'Advanced Micro Devices, Inc.', '4', month(2024, 5)],
  ['PG', 'The Procter & Gamble Company', '10-Q', half2(2022)],
  ['NVO', 'Novo Nordisk A/S', '6-K', quarter(2024, 1)],
  ['SHEL', 'Shell plc', '20-F', year(2023)],
];
const CHS: Array<[string, string, ChForm, Win]> = [
  ['04120344', 'Whitbread PLC', 'officers', year(2023)],
  ['03458224', 'Burberry Group plc', 'accounts', year(2022)],
  ['04412362', 'Next plc', 'confirmation', year(2024)],
  ['01664812', 'Kingfisher plc', 'officers', year(2024)],
  ['00502851', 'Greggs plc', 'all', year(2023)],
  ['01709784', 'J D Wetherspoon plc', 'officers', year(2022)],
  ['02670969', 'Games Workshop Group PLC', 'all', year(2024)],
  ['06426485', 'Rightmove plc', 'accounts', year(2023)],
  ['04256886', 'Marks and Spencer Group plc', 'officers', year(2023)],
  ['07098618', 'Ocado Group plc', 'all', quarter(2024, 3)],
  ['00053723', 'Pearson plc', 'confirmation', year(2022)],
  ['05202036', 'WH Smith PLC', 'officers', year(2024)],
  ['00102498', 'BP P.L.C.', 'officers', year(2023)],
  ['04190816', 'BT Group plc', 'confirmation', year(2023)],
  ['00023307', 'Diageo plc', 'officers', year(2024)],
  ['03888792', 'GSK plc', 'accounts', year(2023)],
  ['02468686', 'Aviva plc', 'officers', year(2022)],
];

// BATCH 2 (CASES=2): other issuers and other periods, so no case repeats batch 1.
const SEC2: Array<[string, string, SecForm, Win]> = [
  ['PYPL', 'PayPal Holdings, Inc.', '8-K', year(2024)],
  ['CRM', 'Salesforce, Inc.', '10-Q', year(2024)],
  ['QCOM', 'QUALCOMM Incorporated', '4', month(2023, 11)],
  ['TXN', 'Texas Instruments Incorporated', '8-K', year(2023)],
  ['AVGO', 'Broadcom Inc.', '10-K', year(2023)],
  ['ACN', 'Accenture plc', '10-Q', quarter(2024, 3)],
  ['TMO', 'Thermo Fisher Scientific Inc.', '8-K', year(2022)],
  ['ABBV', 'AbbVie Inc.', '4', month(2024, 4)],
  ['MRK', 'Merck & Co., Inc.', '10-Q', half2(2023)],
  ['LLY', 'Eli Lilly and Company', '8-K', year(2024)],
  ['DHR', 'Danaher Corporation', '10-K', year(2022)],
  ['LIN', 'Linde plc', '10-Q', year(2023)],
  ['UPS', 'United Parcel Service, Inc.', '8-K', quarter(2023, 3)],
  ['HON', 'Honeywell International Inc.', '8-K', year(2022)],
  ['GE', 'General Electric Company', '10-K', year(2023)],
  ['MMM', '3M Company', '8-K', year(2023)],
  ['LMT', 'Lockheed Martin Corporation', '10-Q', year(2024)],
  ['RTX', 'RTX Corporation', '8-K', year(2022)],
  ['DE', 'Deere & Company', '4', month(2024, 1)],
  ['GILD', 'Gilead Sciences, Inc.', '8-K', quarter(2024, 2)],
  ['MU', 'Micron Technology, Inc.', '10-Q', year(2023)],
  ['AMAT', 'Applied Materials, Inc.', '8-K', year(2024)],
  ['BKNG', 'Booking Holdings Inc.', '10-Q', quarter(2024, 1)],
  ['UBER', 'Uber Technologies, Inc.', '10-K', year(2024)],
  ['ABT', 'Abbott Laboratories', '10-Q', year(2022)],
  ['BMY', 'Bristol-Myers Squibb Company', '8-K', year(2024)],
  ['NEE', 'NextEra Energy, Inc.', '8-K', year(2023)],
  ['DUK', 'Duke Energy Corporation', '10-Q', year(2023)],
  ['COP', 'ConocoPhillips', '10-K', year(2024)],
  ['SLB', 'Schlumberger Limited', '4', month(2024, 6)],
  ['T', 'AT&T Inc.', '8-K', year(2022)],
  ['VZ', 'Verizon Communications Inc.', '10-Q', half2(2024)],
  ['TMUS', 'T-Mobile US, Inc.', '8-K', year(2023)],
  ['CMCSA', 'Comcast Corporation', '10-K', year(2023)],
  ['HSBC', 'HSBC Holdings plc', '6-K', quarter(2024, 3)],
  ['BP', 'BP p.l.c.', '20-F', year(2024)],
  ['UL', 'Unilever PLC', '20-F', year(2023)],
  ['AZN', 'AstraZeneca PLC', '20-F', year(2022)],
  ['STLA', 'Stellantis N.V.', '6-K', year(2023)],
  ['PHG', 'Koninklijke Philips N.V.', '20-F', year(2024)],
  ['E', 'Eni S.p.A.', '20-F', year(2023)],
  ['SNY', 'Sanofi', '20-F', year(2024)],
  ['ING', 'ING Groep N.V.', '6-K', year(2024)],
  ['BBVA', 'Banco Bilbao Vizcaya Argentaria, S.A.', '6-K', year(2023)],
];
const CHS2: Array<[string, string, ChForm, Win]> = [
  ['00445790', 'Tesco PLC', 'confirmation', year(2023)],
  ['00185647', 'J Sainsbury plc', 'accounts', year(2024)],
  ['07524813', 'Rolls-Royce Holdings plc', 'officers', year(2022)],
  ['01470151', 'BAE Systems plc', 'accounts', year(2023)],
  ['00041424', 'Unilever PLC', 'accounts', year(2023)],
  ['03673048', 'AstraZeneca PLC', 'confirmation', year(2024)],
  ['00617987', 'HSBC Holdings plc', 'accounts', year(2023)],
  ['09501193', 'Lloyds Banking Group plc', 'confirmation', year(2022)],
  ['00048839', 'Barclays PLC', 'officers', year(2024)],
  ['00966425', 'Standard Chartered PLC', 'all', quarter(2023, 2)],
  ['00014169', 'Legal & General Group Plc', 'accounts', year(2024)],
  ['01397169', 'Prudential plc', 'confirmation', year(2023)],
  ['06270876', 'Reckitt Benckiser Group plc', 'accounts', year(2022)],
  ['00029399', 'Associated British Foods plc', 'confirmation', year(2024)],
  ['04088814', 'Compass Group PLC', 'officers', year(2023)],
  ['05134454', 'InterContinental Hotels Group PLC', 'all', half2(2023)],
  ['04031152', 'National Grid plc', 'accounts', year(2024)],
  ['02366619', 'Severn Trent Plc', 'all', year(2022)],
  ['06559020', 'United Utilities Group PLC', 'confirmation', year(2023)],
  ['03407696', 'British American Tobacco p.l.c.', 'accounts', year(2023)],
  ['03236483', 'Imperial Brands PLC', 'confirmation', year(2024)],
  ['01833679', 'Vodafone Group Plc', 'all', year(2024)],
  ['04967001', 'ITV plc', 'confirmation', year(2023)],
  ['03748077', 'WPP plc', 'accounts', year(2024)],
  ['07754183', 'RELX PLC', 'accounts', year(2023)],
  ['02938431', 'Experian plc', 'all', year(2023)],
  ['00032481', 'Smith & Nephew plc', 'confirmation', year(2024)],
  ['00425065', 'Schroders plc', 'accounts', year(2022)],
  ['03849958', 'Admiral Group plc', 'confirmation', year(2024)],
  ['08592515', 'Auto Trader Group plc', 'all', quarter(2024, 1)],
  ['00543351', 'Howden Joinery Group Plc', 'accounts', year(2023)],
];
// BATCH 3 (CASES=3): other issuers again, none an earlier batch or a validator ask used.
const SEC3: Array<[string, string, SecForm, Win]> = [
  ['ADP', 'Automatic Data Processing, Inc.', '8-K', year(2023)],
  ['ISRG', 'Intuitive Surgical, Inc.', '10-Q', year(2023)],
  ['NOW', 'ServiceNow, Inc.', '4', month(2024, 2)],
  ['INTU', 'Intuit Inc.', '10-K', year(2024)],
  ['ADI', 'Analog Devices, Inc.', '8-K', year(2022)],
  ['LRCX', 'Lam Research Corporation', '10-Q', half2(2023)],
  ['KLAC', 'KLA Corporation', '8-K', quarter(2024, 3)],
  ['PANW', 'Palo Alto Networks, Inc.', '4', month(2023, 9)],
  ['SNPS', 'Synopsys, Inc.', '10-K', year(2023)],
  ['CDNS', 'Cadence Design Systems, Inc.', '8-K', year(2024)],
  ['MDLZ', 'Mondelez International, Inc.', '10-Q', year(2022)],
  ['MO', 'Altria Group, Inc.', '8-K', year(2023)],
  ['PM', 'Philip Morris International Inc.', '10-K', year(2022)],
  ['CL', 'Colgate-Palmolive Company', '8-K', quarter(2023, 2)],
  ['KMB', 'Kimberly-Clark Corporation', '10-Q', year(2024)],
  ['GIS', 'General Mills, Inc.', '8-K', year(2022)],
  ['TGT', 'Target Corporation', '10-K', year(2024)],
  ['LOW', "Lowe's Companies, Inc.", '8-K', year(2023)],
  ['TJX', 'The TJX Companies, Inc.', '10-Q', half2(2024)],
  ['MAR', 'Marriott International, Inc.', '8-K', year(2024)],
  ['HLT', 'Hilton Worldwide Holdings Inc.', '10-Q', year(2023)],
  ['DAL', 'Delta Air Lines, Inc.', '8-K', quarter(2024, 1)],
  ['FDX', 'FedEx Corporation', '10-K', year(2023)],
  ['UNP', 'Union Pacific Corporation', '8-K', year(2022)],
  ['CSX', 'CSX Corporation', '4', month(2024, 2)],
  ['WM', 'Waste Management, Inc.', '10-Q', year(2023)],
  ['EMR', 'Emerson Electric Co.', '8-K', year(2023)],
  ['ETN', 'Eaton Corporation plc', '10-K', year(2024)],
  ['GD', 'General Dynamics Corporation', '8-K', year(2024)],
  ['NOC', 'Northrop Grumman Corporation', '10-Q', half2(2022)],
  ['VRTX', 'Vertex Pharmaceuticals Incorporated', '8-K', year(2023)],
  ['REGN', 'Regeneron Pharmaceuticals, Inc.', '4', month(2024, 6)],
  ['AMGN', 'Amgen Inc.', '10-K', year(2022)],
  ['CVS', 'CVS Health Corporation', '8-K', year(2024)],
  ['SYK', 'Stryker Corporation', '10-Q', year(2024)],
  ['SPGI', 'S&P Global Inc.', '8-K', year(2023)],
  ['GS', 'The Goldman Sachs Group, Inc.', '10-K', year(2023)],
  ['SCHW', 'The Charles Schwab Corporation', '10-Q', half2(2023)],
  ['RIO', 'Rio Tinto plc', '20-F', year(2023)],
  ['BHP', 'BHP Group Limited', '6-K', quarter(2024, 2)],
  ['TTE', 'TotalEnergies SE', '20-F', year(2024)],
  ['EQNR', 'Equinor ASA', '6-K', quarter(2023, 4)],
  ['SAN', 'Banco Santander, S.A.', '20-F', year(2022)],
  ['HMC', 'Honda Motor Co., Ltd.', '20-F', year(2024)],
  ['INFY', 'Infosys Limited', '6-K', quarter(2024, 4)],
  ['NOK', 'Nokia Corporation', '20-F', year(2023)],
];
const CHS3: Array<[string, string, ChForm, Win]> = [
  ['02231246', 'THE SAGE GROUP PLC.', 'accounts', year(2024)],
  ['00358948', 'BUNZL PUBLIC LIMITED COMPANY', 'confirmation', year(2023)],
  ['00040932', 'HALMA PUBLIC LIMITED COMPANY', 'officers', year(2024)],
  ['04267576', 'INTERTEK GROUP PLC', 'accounts', year(2023)],
  ['00206132', 'CRODA INTERNATIONAL PUBLIC LIMITED COMPANY', 'confirmation', year(2024)],
  ['00137013', 'SMITHS GROUP PLC', 'all', quarter(2024, 4)],
  ['00714275', 'IMI PLC', 'officers', year(2023)],
  ['05393279', 'RENTOKIL INITIAL PLC', 'accounts', year(2024)],
  ['05172586', 'THE BERKELEY GROUP HOLDINGS PLC', 'confirmation', year(2023)],
  ['01818486', 'PERSIMMON PUBLIC LIMITED COMPANY', 'all', half2(2024)],
  ['00296805', 'TAYLOR WIMPEY PLC', 'accounts', year(2022)],
  ['04369054', 'LAND SECURITIES GROUP PLC', 'confirmation', year(2024)],
  ['00167591', 'SEGRO PUBLIC LIMITED COMPANY', 'officers', year(2022)],
  ['01142830', '3I GROUP PLC', 'accounts', year(2024)],
  ['03183415', "ST. JAMES'S PLACE PLC", 'confirmation', year(2022)],
  ['11444019', 'M&G PLC', 'all', year(2023)],
  ['03033654', 'CENTRICA PLC', 'officers', year(2024)],
  ['02366640', 'PENNON GROUP PLC', 'accounts', year(2023)],
  ['01888425', 'JD SPORTS FASHION PLC', 'confirmation', year(2023)],
  ['06035106', 'FRASERS GROUP PLC', 'all', quarter(2023, 3)],
  ['04708277', 'DUNELM GROUP PLC', 'accounts', year(2024)],
  ['08860726', 'INFORMA PLC', 'officers', year(2023)],
  ['00596337', 'SPIRAX GROUP PLC', 'confirmation', year(2024)],
  ['06209386', 'MONDI PLC', 'accounts', year(2022)],
  ['01372603', 'BELLWAY P L C', 'confirmation', year(2023)],
];
const CASES2 = process.env.CASES === '2';
const CASES3 = process.env.CASES === '3';
const SEC_LIST = CASES3 ? SEC3 : CASES2 ? SEC2 : SEC;
const CHS_LIST = CASES3 ? CHS3 : CASES2 ? CHS2 : CHS;

// ------------------------------------------------------------------ EDGAR, raw

async function secJson(url: string): Promise<any> {
  for (let i = 0; i < 3; i++) {
    const res = await fetch(url, { headers: { 'User-Agent': SEC_UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
    if (res.ok) return res.json();
    if (res.status === 404) return null;
    await sleep(2000);
  }
  throw new Error(`${url} failed`);
}
const tickerRows = Object.values((await secJson('https://www.sec.gov/files/company_tickers.json')) ?? {}) as Array<{ cik_str: number; ticker: string; title: string }>;

interface Row { form: string; date: string; report: string; acc: string; doc: string }
async function secAll(cik: string, from: string): Promise<{ name: string; rows: Row[] }> {
  const sub = await secJson(`https://data.sec.gov/submissions/CIK${cik}.json`);
  const blocks = [sub.filings.recent];
  for (const f of sub.filings.files ?? []) if (f.filingTo >= from) { await sleep(150); blocks.push(await secJson(`https://data.sec.gov/submissions/${f.name}`)); }
  const rows: Row[] = [];
  for (const b of blocks) for (let i = 0; i < b.form.length; i++) rows.push({ form: String(b.form[i]), date: b.filingDate[i], report: b.reportDate[i] ?? '', acc: b.accessionNumber[i], doc: b.primaryDocument[i] ?? '' });
  return { name: String(sub.name), rows };
}

// ------------------------------------------------------------------ Companies House, raw

const MON: Record<string, string> = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
async function chAll(number: string, from: string): Promise<Array<{ date: string; type: string }>> {
  const out: Array<{ date: string; type: string }> = [];
  for (let page = 1; page <= 80; page++) {
    const res = await fetch(`${CH}/company/${number}/filing-history?page=${page}`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; truvian-pool/1.0; +https://truvian.xyz)' }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Companies House ${number} page ${page}: HTTP ${res.status}`);
    const html = await res.text();
    // Every filing row: a date cell (class nowrap) then the type cell (class filing-type).
    const cells = [...html.matchAll(/<td class="nowrap">\s*(\d{1,2}) (\w{3}) (\d{4})\s*<\/td>\s*<td class="filing-type[^"]*">\s*([^<\s][^<]*?)\s*<\/td>/g)];
    if (!cells.length) break;
    let older = false;
    for (const c of cells) {
      const date = `${c[3]}-${MON[c[2]!]}-${c[1]!.padStart(2, '0')}`;
      out.push({ date, type: c[4]!.trim() });
      if (date < from) older = true;
    }
    if (older) break;
    await sleep(400);
  }
  return out;
}

// ------------------------------------------------------------------ wording

const SEC_FORM_WORDS: Record<SecForm, { one: string; many: string; ask: string; note?: string }> = {
  '10-K': { one: 'annual report on Form 10-K', many: 'annual reports on Form 10-K', ask: 'annual reports on Form 10-K' },
  '10-Q': { one: 'quarterly report on Form 10-Q', many: 'quarterly reports on Form 10-Q', ask: 'Form 10-Q quarterly reports' },
  '8-K': { one: 'current report on Form 8-K', many: 'current reports on Form 8-K', ask: 'Form 8-K current reports' },
  '4': { one: 'Form 4 insider-transaction report', many: 'Form 4 insider-transaction reports', ask: 'Form 4 insider-transaction reports' },
  '20-F': { one: 'annual report on Form 20-F', many: 'annual reports on Form 20-F', ask: 'Form 20-F annual reports' },
  '6-K': { one: 'Form 6-K report of a foreign issuer', many: 'Form 6-K reports', ask: 'Form 6-K reports' },
};
const CH_FORM_WORDS: Record<ChForm, { many: string; ask: string; re: RegExp; miner: string }> = {
  accounts: { many: 'annual accounts filings (form types AA)', ask: 'sets of annual accounts', re: /^AA/, miner: 'accounts' },
  confirmation: { many: 'confirmation statements (CS01)', ask: 'confirmation statements', re: /^CS01/, miner: 'confirmation statements' },
  officers: { many: 'officer filings: appointments (AP01/AP03), terminations (TM01/TM02) and changes of details (CH01/CH03)', ask: 'director or secretary filings (appointments, resignations and changes of details)', re: /^(AP|TM|CH)0\d/, miner: 'officer changes' },
  all: { many: 'filings of every type', ask: 'filings of any type', re: /./, miner: '' },
};

const SCENARIOS = [
  'Our compliance team is back-testing a filings alert for {who}.',
  'An analyst covering {who} wants to reconcile a disclosure tracker.',
  'For a due-diligence memo on {who}, we need a filing count from the regulator.',
  'A journalist is checking how often {who} reported to the regulator.',
  'Our investor-relations benchmark includes {who}.',
  'A lender monitoring covenants for {who} audits its filing history.',
  'An ESG data vendor wants to verify a figure it holds for {who}.',
  'A student project compares disclosure activity, starting with {who}.',
  'Our risk desk keeps a regulatory-calendar file on {who}.',
  'A fund\'s stewardship team is reviewing {who}.',
  'An auditor wants an independent count from the public register for {who}.',
  'We are building a dataset of corporate disclosures, and {who} is the first entry.',
] as const;
const ASKS = [
  'How many {forms} did it file {period}?',
  'Count the {forms} it filed {period}, by filing date.',
  'What is the number of {forms} filed {period}? Name the latest one.',
  'Give the exact count of {forms} filed {period} and the date of the most recent.',
  'How many {forms} appear in its filing history {period}?',
  'Tell me how many {forms} it submitted {period}.',
] as const;

// Batch 2 adds scenarios of its own so there are enough wording pairs beyond those batch 1 used.
const SCENARIOS_EXTRA = [
  'Our treasury team is building an early-warning list for counterparties, and {who} is on it.',
  'A credit analyst is writing an annual review of {who}.',
  'An M&A adviser is compiling a timeline of public disclosures by {who}.',
  'A compliance vendor is testing its filings feed against {who}.',
  'An academic is coding filing frequency for a study that includes {who}.',
  'A proxy adviser is preparing for the annual meeting of {who}.',
  'Our legal team is checking a representation about disclosure by {who}.',
  'A market-surveillance analyst is reviewing {who} for unusual reporting gaps.',
  'A sustainability analyst is cross-checking climate and governance disclosures by {who}.',
  'Our data team is validating a regulatory-events dataset, starting with {who}.',
] as const;

// CASES=3 uses only these scenario sentences, none of which an earlier batch used.
const SCENARIOS_3 = [
  'A bond investor is reviewing how regularly {who} reports.',
  'Our supplier-risk platform keeps a disclosure history for {who}.',
  'A corporate-governance course uses {who} as a worked example.',
  'A short seller\'s research note on {who} questions its disclosure cadence.',
  'An index provider is checking the reporting record of {who}.',
  'A newsroom data desk is building a chart of filings by {who}.',
  'A whistle-blower hotline triage team is looking at {who}.',
  'An investment-club member wants to verify a claim about {who}.',
  'A regulatory-technology startup is testing its parser on {who}.',
  'An activist investor is preparing a letter to the board of {who}.',
  'A pension trustee is reviewing the disclosure record of {who}.',
  'A competitive-intelligence analyst is profiling {who}.',
] as const;
const scenarioList = (): readonly string[] => (CASES3 ? SCENARIOS_3 : CASES2 ? [...SCENARIOS, ...SCENARIOS_EXTRA] : [...SCENARIOS]);

function combos(salt: string): Array<[number, number]> {
  const base: Array<[number, number]> = [];
  for (let i = 0; i < SCENARIOS.length; i++) for (let j = 0; j < ASKS.length; j++) base.push([i, j]);
  // AVOID="filings-batch1:44": wording pairs an earlier batch used, so a second batch never repeats
  // one with only the company or period changed (the pool rejects 85% similarity).
  const used = new Set<string>();
  for (const spec of (process.env.AVOID ?? '').split(',').filter(Boolean)) {
    const [ps, pn] = spec.split(':');
    for (const p of [...base].sort((x, y) => h(`${ps}${x}`).compare(h(`${ps}${y}`))).slice(0, Number(pn))) used.add(String(p));
  }
  const scenarios = scenarioList();
  const all: Array<[number, number]> = [];
  for (let i = 0; i < scenarios.length; i++) for (let j = 0; j < ASKS.length; j++) all.push([i, j]);
  return all.sort((x, y) => h(`${salt}${x}`).compare(h(`${salt}${y}`))).filter((x) => !used.has(String(x)));
}
const fmt = (d: string) => { const [y, m, dd] = d.split('-'); return `${Number(dd)} ${MONTHS[Number(m) - 1]} ${y}`; };

// ------------------------------------------------------------------ build

interface Built { c: Case; prompt?: string; truth: string; chosen: string; rejected: string; source_url: string; count: number; mistake: string }
const built: Built[] = [];
const skipped: unknown[] = [];

for (const [ticker, name0, formRaw, win] of SEC_LIST) {
  let name = name0;
  const form = formRaw;
  const c: SecCase = { kind: 'sec', ticker, name, form, win };
  try {
    const t = tickerRows.find((r) => r.ticker === ticker);
    if (!t) throw new Error('ticker not in SEC table');
    const cik = String(t.cik_str).padStart(10, '0');
    const { rows, name: edgarName } = await secAll(cik, win.prev.from < win.from ? win.prev.from : win.from);
    name = edgarName; // EDGAR's own name for the filer
    const inWin = (r: Row, w: { from: string; to: string }) => r.date >= w.from && r.date <= w.to;
    const hits = rows.filter((r) => r.form === form && inWin(r, win)).sort((a, b) => (a.date < b.date ? -1 : 1));
    const amend = rows.filter((r) => r.form === `${form}/A` && inWin(r, win)).length;
    if (amend) { skipped.push({ ticker, form, why: `${amend} amendment(s) in window` }); continue; }
    const miner = await monitorFilings(`${ticker} ${form === '4' ? 'Form 4' : form}`, win.miner);
    if (miner.filing_count !== hits.length) { skipped.push({ ticker, form, why: `miner ${miner.filing_count} vs raw ${hits.length}` }); continue; }

    // Realistic mistakes, each computed from the same data.
    const byReport = rows.filter((r) => r.form === form && r.report >= win.from && r.report <= win.to).length;
    const prev = rows.filter((r) => r.form === form && inWin(r, win.prev)).length;
    const every = rows.filter((r) => inWin(r, win)).length;
    const W = SEC_FORM_WORDS[form];
    const mistakes: Array<[string, number, string]> = [];
    if (form === '10-Q' && win.words.startsWith('in calendar')) mistakes.push(['one per quarter', 4, `${name} files a 10-Q every quarter, so it filed 4 quarterly reports ${win.words}.`]);
    if (byReport !== hits.length && (form === '10-K' || form === '10-Q' || form === '20-F')) mistakes.push(['report period', byReport, `${byReport} ${byReport === 1 ? `${W.one} has a reporting period` : `${W.many} have reporting periods`} ending ${win.words}, so ${name} filed ${byReport}.`]);
    if (prev !== hits.length) mistakes.push(['wrong period', prev, `${name} filed ${prev} ${prev === 1 ? W.one : W.many} (EDGAR, ${win.prev.words}).`]);
    if (every !== hits.length) mistakes.push(['every form', every, `${name} filed ${every} reports with the SEC ${win.words}, according to its EDGAR filing index.`]);
    if (!mistakes.length) { skipped.push({ ticker, form, why: 'no mistake differs from the truth' }); continue; }
    const pick = mistakes[h(`${ticker}${form}`)[0]! % mistakes.length]!;

    const last = hits[hits.length - 1];
    const url = (r: Row) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${r.acc.replace(/-/g, '')}/${r.doc || `${r.acc}-index.htm`}`;
    const dates = hits.length <= 12 ? ` Filing dates: ${hits.map((r) => fmt(r.date)).join('; ')}.` : ` First ${fmt(hits[0]!.date)}, last ${fmt(last!.date)}.`;
    const truth = hits.length
      ? `${hits.length}. ${name} (CIK ${Number(cik)}, ${ticker}) filed ${hits.length} ${hits.length === 1 ? W.one : W.many} with the SEC ${win.words}${win.words.startsWith('between') ? '' : ` (${fmt(win.from)} to ${fmt(win.to)})`}, counted by EDGAR filing date; no amendments (${form}/A) fall in the period.${dates} Latest: ${url(last!)}. Source: SEC EDGAR filing index, https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=${encodeURIComponent(form)}`
      : `0. ${name} (CIK ${Number(cik)}) filed no ${W.many} with the SEC ${win.words}. Source: SEC EDGAR filing index.`;
    const chosen = hits.length ? `${hits.length} ${hits.length === 1 ? W.one : W.many} ${win.words} (by filing date), the latest on ${fmt(last!.date)}.` : `0: no ${W.many} ${win.words}.`;
    built.push({ c, truth, chosen, rejected: pick[2], source_url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=${encodeURIComponent(form)}`, count: hits.length, mistake: pick[0] });
  } catch (err) {
    skipped.push({ ticker, form, why: err instanceof Error ? err.message : String(err) });
  }
  await sleep(300);
}

for (const [number, expectName, form, win] of CHS_LIST) {
  const c: ChCase = { kind: 'ch', number, name: expectName, form, win };
  try {
    const rec = await companiesHouseById(number);
    if (!rec || rec.legal_name.toLowerCase().replace(/\W/g, '') !== expectName.toLowerCase().replace(/\W/g, '')) { skipped.push({ number, why: `register name ${rec?.legal_name}` }); continue; }
    const name = rec.legal_name;
    c.name = name;
    const all = await chAll(number, win.prev.from < win.from ? win.prev.from : win.from);
    const W = CH_FORM_WORDS[form];
    const inWin = (r: { date: string }, w: { from: string; to: string }) => r.date >= w.from && r.date <= w.to;
    const hits = all.filter((r) => inWin(r, win) && W.re.test(r.type)).sort((a, b) => (a.date < b.date ? -1 : 1));
    const miner = await monitorFilings(`${name}${W.miner ? ` ${W.miner}` : ''}`, win.miner);
    if (miner.filing_count !== hits.length) { skipped.push({ number, form, why: `miner ${miner.filing_count} vs raw ${hits.length}` }); continue; }
    const prev = all.filter((r) => inWin(r, win.prev) && W.re.test(r.type)).length;
    const every = all.filter((r) => inWin(r, win)).length;
    const mistakes: Array<[string, number, string]> = [];
    if (prev !== hits.length) mistakes.push(['wrong period', prev, `${name} filed ${prev} ${W.ask} at Companies House (${win.prev.words}).`]);
    if (form !== 'all' && every !== hits.length) mistakes.push(['every form', every, `${name} has ${every} entries in its Companies House filing history ${win.words}, so it filed ${every}.`]);
    if (form === 'all') mistakes.push(['one a year', 2, `${name} files its accounts and a confirmation statement each year, so it made 2 filings ${win.words}.`]);
    const pick = mistakes.find((m) => m[1] !== hits.length && m[0] !== 'one a year') ?? mistakes.find((m) => m[1] !== hits.length);
    if (!pick) { skipped.push({ number, form, why: 'no mistake differs from the truth' }); continue; }
    const types = new Map<string, number>();
    for (const r of hits) types.set(r.type, (types.get(r.type) ?? 0) + 1);
    const mix = [...types.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t, n]) => `${n} ${t}`).join(', ');
    const last = hits[hits.length - 1];
    const src = `${CH}/company/${number}/filing-history`;
    const truth = hits.length
      ? `${hits.length}. ${name} (company number ${number}) filed ${hits.length} ${W.many} at Companies House ${win.words}${win.words.startsWith('between') ? '' : ` (${fmt(win.from)} to ${fmt(win.to)})`}, counted by the date each filing was registered.${form === 'all' || form === 'officers' ? ` By type: ${mix}.` : ''} Latest: ${last!.type} on ${fmt(last!.date)}. Source: ${src}`
      : `0. ${name} (company number ${number}) filed no ${W.many} at Companies House ${win.words}. Source: ${src}`;
    const chosen = hits.length ? `${hits.length} ${W.ask} ${win.words}; the latest was a ${last!.type} on ${fmt(last!.date)}.` : `0: none ${win.words}.`;
    built.push({ c, truth, chosen, rejected: pick[2], source_url: src, count: hits.length, mistake: pick[0] });
  } catch (err) {
    skipped.push({ number, form, why: err instanceof Error ? err.message : String(err) });
  }
  await sleep(500);
}

// ------------------------------------------------------------------ write

const free = combos(process.env.BATCH ?? 'filings-batch1');
const manifest: unknown[] = [];
for (const [i, b] of built.entries()) {
  const [s, q] = free[i]!;
  const c = b.c;
  const who = c.kind === 'sec' ? `${c.name} (ticker ${c.ticker})` : `${c.name} (Companies House number ${c.number})`;
  const forms = c.kind === 'sec' ? SEC_FORM_WORDS[c.form].ask : CH_FORM_WORDS[c.form].ask;
  const where = c.kind === 'sec' ? 'with the SEC' : 'at Companies House';
  const scenario = scenarioList()[s]!;
  const prompt = `${scenario.replace('{who}', who)} ${ASKS[q]!.replace('{forms}', forms).replace('{period}', `${where} ${c.win.words}`)}`;
  process.stdout.write(`${JSON.stringify({
    prompt, truth: b.truth, chosen: b.chosen, rejected: b.rejected, label_kind: 'preference_pair', intent_id: 'REGULATORY_FILING_MONITOR_GENERAL',
    provenance: { source_kind: 'official_register', source_url: b.source_url },
  })}\n`);
  manifest.push({ entity: c.kind === 'sec' ? c.ticker : c.number, form: c.form, from: c.win.from, to: c.win.to, count: b.count, mistake: b.mistake });
}
console.error(JSON.stringify({ rows: built.length, skipped }, null, 1));
console.error(JSON.stringify(manifest));
