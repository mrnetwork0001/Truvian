/**
 * Regulatory filings of an issuer over a period, from the regulator's own
 * index: SEC EDGAR for US-registered issuers (and foreign issuers that file
 * with the SEC), UK Companies House for UK companies, and ASX company
 * announcements for Australian-listed issuers (src/filings/asx.ts).
 *
 * An ASX entity is an ASX code ("WOW", "ASX:WOW", "WOW.AX"), a name with the
 * code ("Woolworths Group (ASX:WOW)"), or a company name that resolves to an
 * ASX listing when the request mentions ASX or Australia, or when no SEC
 * filer or UK company matches ("Medibank", "Qantas", "Woolworths Group").
 * ASX queries are answered from ASX's announcements lists with the same
 * fields: entity, filing_count, filings (titles, newest first), urls.
 *
 *   entity: "Amcor", "AMCR", "Amcor 10-Q", "Woolworths Group annual reports",
 *           "Greggs PLC accounts", "ASX:WOW", "WOW"
 *   period: "last 12 months", "past 90 days", "2025", "Q3 2025", "October-December 2022",
 *           "since 2025-06-01", "year to date", "between 2024-01-01 and 2024-06-30"
 *
 * A form named in the entity ("10-Q", "8-K", "annual report", "accounts",
 * "confirmation statement") restricts the count to those forms (amendments
 * included); otherwise every filing in the window counts, insider (Form 4)
 * and ownership filings included, as EDGAR lists them. The count is exact for
 * the window; the list shows the newest 25.
 */
import { LiveInputError, LiveNotFoundError, LiveUpstreamError } from '../live/common.js';
import { compareNames } from '../registry/names.js';
import { companiesHouseById, companiesHouseByName, ukCompanyNumber } from '../registry/sources.js';
import { monitorAsxFilings, parseAsxMentions, planAsx, type AsxPlan } from './asx.js';

const SEC_UA = process.env.SEC_USER_AGENT ?? 'Truvian truth API https://truvian.xyz';
const CH = 'https://find-and-update.company-information.service.gov.uk';
const LIST_MAX = 25;

export class FilingInputError extends Error {}
export class FilingNotFoundError extends Error {}
export class FilingUpstreamError extends Error {}

// ---------------------------------------------------------------- period

export interface Period { from: string; to: string; label: string; assumed: boolean }
const iso = (d: Date) => d.toISOString().slice(0, 10);
const NUM: Record<string, number> = { one: 1, a: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, eighteen: 18, twenty: 20, thirty: 30, ninety: 90 };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function parsePeriod(raw: string, now = new Date()): Period {
  const p = raw.trim().toLowerCase();
  const today = iso(now);
  const back = (unit: 'day' | 'week' | 'month' | 'year', n: number) => {
    const d = new Date(now);
    if (unit === 'day') d.setUTCDate(d.getUTCDate() - n);
    if (unit === 'week') d.setUTCDate(d.getUTCDate() - 7 * n);
    if (unit === 'month') d.setUTCMonth(d.getUTCMonth() - n);
    if (unit === 'year') d.setUTCFullYear(d.getUTCFullYear() - n);
    return iso(d);
  };
  let m: RegExpExecArray | null;
  if (!p) return { from: back('month', 12), to: today, label: 'the last 12 months', assumed: true };
  if ((m = /(?:last|past|previous|trailing)\s+(\d+|[a-z]+)\s+(day|week|month|year)s?/.exec(p))) {
    const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : NUM[m[1]!];
    if (n) return { from: back(m[2] as 'day', n), to: today, label: `the last ${n} ${m[2]}${n > 1 ? 's' : ''}`, assumed: false };
  }
  if ((m = /(?:last|past|previous)\s+(day|week|month|year|quarter)\b/.exec(p))) {
    if (m[1] === 'quarter') return { from: back('month', 3), to: today, label: 'the last 3 months', assumed: false };
    return { from: back(m[1] as 'day', 1), to: today, label: `the last ${m[1]}`, assumed: false };
  }
  if (/year[- ]to[- ]date|\bytd\b|this year/.test(p)) return { from: `${now.getUTCFullYear()}-01-01`, to: today, label: `${now.getUTCFullYear()} to date`, assumed: false };
  if ((m = /(\d{4}-\d{2}-\d{2})\s*(?:to|until|through|-|–|and)\s*(\d{4}-\d{2}-\d{2})/.exec(p))) return { from: m[1]!, to: m[2]!, label: `${m[1]} to ${m[2]}`, assumed: false };
  if ((m = /(?:since|after|from)\s+(\d{4}-\d{2}-\d{2})/.exec(p))) return { from: m[1]!, to: today, label: `${m[1]} to ${today}`, assumed: false };
  if ((m = /^(?:on\s+)?(\d{4}-\d{2}-\d{2})$/.exec(p))) return { from: m[1]!, to: m[1]!, label: `the single day ${m[1]}`, assumed: false };
  if ((m = /\bq([1-4])\s*(?:fy)?\s*(\d{4})\b|\b(\d{4})\s*q([1-4])\b/.exec(p))) {
    const q = Number(m[1] ?? m[4]); const y = Number(m[2] ?? m[3]);
    const from = `${y}-${String(3 * q - 2).padStart(2, '0')}-01`;
    const end = new Date(Date.UTC(y, 3 * q, 0));
    return { from, to: iso(end), label: `Q${q} ${y}`, assumed: false };
  }
  if ((m = new RegExp(`\\b(${MONTHS.join('|')})\\s*(?:-|–|to|through|until|and)\\s*(${MONTHS.join('|')})\\s+(\\d{4})\\b`).exec(p))) {
    const m1 = MONTHS.indexOf(m[1]!); const m2 = MONTHS.indexOf(m[2]!); const y = Number(m[3]);
    if (m1 <= m2) {
      const cap = (s: string) => `${s[0]!.toUpperCase()}${s.slice(1)}`;
      return { from: iso(new Date(Date.UTC(y, m1, 1))), to: iso(new Date(Date.UTC(y, m2 + 1, 0))), label: `${cap(m[1]!)} to ${cap(m[2]!)} ${y}`, assumed: false };
    }
  }
  if ((m = new RegExp(`\\b(${MONTHS.join('|')})\\s+(\\d{4})\\b`).exec(p))) {
    const mo = MONTHS.indexOf(m[1]!); const y = Number(m[2]);
    return { from: iso(new Date(Date.UTC(y, mo, 1))), to: iso(new Date(Date.UTC(y, mo + 1, 0))), label: `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${y}`, assumed: false };
  }
  if ((m = /\b(?:between\s+)?(19\d\d|20\d\d)\s*(?:-|–|to|and|through)\s*(19\d\d|20\d\d)\b/.exec(p))) return { from: `${m[1]}-01-01`, to: `${m[2]}-12-31`, label: `${m[1]} to ${m[2]}`, assumed: false };
  if ((m = /(?:since|after|from)\s+(19\d\d|20\d\d)\b/.exec(p))) return { from: `${m[1]}-01-01`, to: today, label: `${m[1]} to date`, assumed: false };
  if ((m = /\b(19\d\d|20\d\d)\b/.exec(p))) return { from: `${m[1]}-01-01`, to: `${m[1]}-12-31`, label: m[1]!, assumed: false };
  if (/latest|most recent|recent|current/.test(p)) return { from: back('month', 12), to: today, label: 'the last 12 months', assumed: true };
  throw new FilingInputError(`period "${raw.slice(0, 60)}" is not understood: use e.g. "last 12 months", "2025", "Q3 2025" or "2025-01-01 to 2025-06-30"`);
}

// ---------------------------------------------------------------- forms

interface FormFilter { label: string; sec: RegExp | null; ch: RegExp | null }
/** Forms a request can name, with the SEC form codes and Companies House types they mean. */
const FORMS: Array<{ re: RegExp; f: FormFilter }> = [
  { re: /\b10-?k\b/i, f: { label: '10-K', sec: /^10-K(\/A)?$|^10-K405/, ch: null } },
  { re: /\b10-?q\b/i, f: { label: '10-Q', sec: /^10-Q(\/A)?$/, ch: null } },
  { re: /\b8-?k\b/i, f: { label: '8-K', sec: /^8-K(\/A)?$/, ch: null } },
  { re: /\b20-?f\b/i, f: { label: '20-F', sec: /^20-F(\/A)?$/, ch: null } },
  { re: /\b6-?k\b/i, f: { label: '6-K', sec: /^6-K(\/A)?$/, ch: null } },
  { re: /\b40-?f\b/i, f: { label: '40-F', sec: /^40-F(\/A)?$/, ch: null } },
  { re: /\bs-?1\b/i, f: { label: 'S-1', sec: /^S-1(\/A)?$/, ch: null } },
  { re: /\bdef\s*14a\b|\bproxy statements?\b/i, f: { label: 'proxy statements (DEF 14A)', sec: /^DEFA?14A$|^DEFM14A$/, ch: null } },
  { re: /\bform\s*4\b|\binsider (?:filings|trades|transactions)\b/i, f: { label: 'Form 4', sec: /^4(\/A)?$/, ch: null } },
  { re: /\b13f\b/i, f: { label: '13F', sec: /^13F-HR(\/A)?$/, ch: null } },
  { re: /\bsc\s*13[dg]\b|\b13[dg]\b/i, f: { label: 'Schedule 13D/G', sec: /^SC 13[DG](\/A)?$|^SCHEDULE 13[DG](\/A)?$/, ch: null } },
  { re: /\bannual (?:reports?|filings?|accounts)\b/i, f: { label: 'annual reports (10-K, 20-F, 40-F; UK annual accounts)', sec: /^(10-K|20-F|40-F)(\/A)?$/, ch: /^AA/ } },
  { re: /\bquarterly (?:reports?|filings?)\b/i, f: { label: 'quarterly reports (10-Q)', sec: /^10-Q(\/A)?$/, ch: null } },
  { re: /\bcurrent reports?\b/i, f: { label: 'current reports (8-K)', sec: /^8-K(\/A)?$/, ch: null } },
  { re: /\baccounts\b/i, f: { label: 'accounts', sec: /^(10-K|20-F|40-F)(\/A)?$/, ch: /^AA/ } },
  { re: /\bconfirmation statements?\b|\bcs01\b/i, f: { label: 'confirmation statements', sec: null, ch: /^CS01/ } },
  { re: /\b(?:officer|director)s? (?:changes?|appointments?|filings?)\b/i, f: { label: 'officer changes', sec: null, ch: /^(AP|TM|CH)0\d/ } },
];

/** The forms a piece of text names, e.g. "8-K", "10-Q", "annual reports", "confirmation statements". */
export function formsIn(text: string): FormFilter[] {
  const out: FormFilter[] = [];
  for (const { re, f } of FORMS) if (re.test(text) && !out.includes(f)) out.push(f);
  return out;
}

export function splitEntity(raw: string): { name: string; forms: FormFilter[]; ticker: string | undefined; cik: string | undefined } {
  let s = ` ${raw} `;
  // Identifiers given with the name: "Amcor plc (CIK 0001748790)" or a CIK beside an LEI. A CIK names the
  // SEC filer outright; an LEI is not an EDGAR key, so it is set aside rather than read as part of the name.
  let cik: string | undefined;
  const cikM = /\bCIK\s*[:#]?\s*0*(\d{1,10})\b/i.exec(s);
  if (cikM && Number(cikM[1]) > 0) { cik = cikM[1]!; s = s.replace(cikM[0], ' '); }
  s = s.replace(/\bLEI\s*[:#]?\s*[A-Z0-9]{20}\b/gi, ' ');
  // "Amcor plc (AMCR)", "ATLASSIAN CORPORATION (TEAM)", "(NASDAQ: TEAM)": an upper-case ticker in brackets,
  // alone or beside the identifiers above, is the exchange symbol.
  let ticker: string | undefined;
  for (const g of [...s.matchAll(/\(([^()]*)\)/g)]) {
    const parts = g[1]!.split(/[,;]/).map((p) => p.trim().replace(/^(?:NASDAQ|NYSE American|NYSE|AMEX|ticker|symbol)\s*:?\s*/i, '').trim()).filter(Boolean);
    const tk = parts.find((p) => /^[A-Z][A-Z.\-]{0,5}$/.test(p) && !/^(?:PLC|LTD|INC|CORP|LLC|LP|SA|AG|NV|BV|UK|US|USA|GB|EU)\.?$/.test(p));
    if (tk && !ticker) ticker = tk.replace(/\.$/, '');
    if (parts.every((p) => p === tk)) s = s.replace(g[0], ' ');
  }
  const forms: FormFilter[] = [];
  for (const { re, f } of FORMS) {
    if (re.test(s)) { forms.push(f); s = s.replace(new RegExp(re.source, 'gi'), ' '); }
  }
  s = s.replace(/\bp\.\s?l\.\s?c\.?/gi, 'plc').replace(/\b(filings?|reports?|on|sec|edgar|companies house|form|forms|its|the|of|by|for|from|latest|statutory|disclosures?)\b/gi, ' ').replace(/[,;:()]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s && !ticker && !cik) throw new FilingInputError('entity is empty: name the company, ticker or Companies House number');
  return { name: s, forms, ticker, cik };
}

// ---------------------------------------------------------------- EDGAR

async function secJson(url: string): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'User-Agent': SEC_UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  } catch (err) { throw new FilingUpstreamError(`SEC EDGAR did not answer: ${err instanceof Error ? err.message : String(err)}`); }
  if (res.status === 404) return null;
  if (!res.ok) throw new FilingUpstreamError(`SEC EDGAR answered HTTP ${res.status}`);
  return res.json();
}

let tickers: { at: number; rows: Array<{ cik: number; ticker: string; title: string }> } | null = null;
async function tickerTable() {
  if (tickers && Date.now() - tickers.at < 24 * 3600_000) return tickers.rows;
  const d = await secJson('https://www.sec.gov/files/company_tickers.json');
  tickers = { at: Date.now(), rows: Object.values(d ?? {}).map((r: any) => ({ cik: Number(r.cik_str), ticker: String(r.ticker), title: String(r.title) })) };
  return tickers.rows;
}

/** CIK for a ticker, a CIK, or a company name (listed issuers first, then EDGAR's entity index). */
export async function resolveCik(name: string): Promise<{ cik: string; title: string } | null> {
  const pad = (n: number | string) => String(n).padStart(10, '0');
  const cikM = /^(?:cik\s*)?0*(\d{3,10})$/i.exec(name.trim());
  if (cikM && name.trim().length >= 4) return { cik: pad(cikM[1]!), title: name };
  const rows = await tickerTable();
  const t = name.trim().toUpperCase().replace(/^\$/, '');
  const byTicker = rows.find((r) => r.ticker === t);
  if (byTicker && /^[A-Z.\-]{1,6}$/.test(t)) return { cik: pad(byTicker.cik), title: byTicker.title };
  const byName = rows.find((r) => compareNames(name, r.title) !== 'different');
  if (byName) return { cik: pad(byName.cik), title: byName.title };
  const s = await secJson(`https://efts.sec.gov/LATEST/search-index?${new URLSearchParams({ keysTyped: name })}`);
  const hit = s?.hits?.hits?.find((h: any) => compareNames(name, String(h._source?.entity ?? '').replace(/\s*\([^)]*\)\s*$/, '')) !== 'different');
  return hit ? { cik: pad(hit._id), title: String(hit._source.entity) } : null;
}

export interface Filing { date: string; form: string; title: string; url: string }

async function edgar(cik: string, period: Period, forms: FormFilter[]) {
  const sub = await secJson(`https://data.sec.gov/submissions/CIK${cik}.json`);
  if (!sub) throw new FilingNotFoundError(`EDGAR has no filer with CIK ${cik}`);
  const pages = [sub.filings.recent];
  for (const f of sub.filings.files ?? []) {
    if (f.filingTo >= period.from && f.filingFrom <= period.to) pages.push(await secJson(`https://data.sec.gov/submissions/${f.name}`));
  }
  const want = forms.map((f) => f.sec).filter((r): r is RegExp => r !== null);
  const out: Filing[] = [];
  for (const r of pages) {
    if (!r) continue;
    for (let i = 0; i < r.form.length; i++) {
      const date = r.filingDate[i];
      if (date < period.from || date > period.to) continue;
      const form = String(r.form[i]);
      if (want.length && !want.some((re) => re.test(form))) continue;
      const acc = String(r.accessionNumber[i]);
      const doc = String(r.primaryDocument[i] ?? '');
      const cikNum = String(Number(cik));
      const url = doc ? `https://www.sec.gov/Archives/edgar/data/${cikNum}/${acc.replace(/-/g, '')}/${doc}` : `https://www.sec.gov/Archives/edgar/data/${cikNum}/${acc.replace(/-/g, '')}/${acc}-index.htm`;
      const desc = String(r.primaryDocDescription[i] ?? '').trim();
      const extra = [r.reportDate[i] ? `period ${r.reportDate[i]}` : '', r.items[i] ? `items ${r.items[i]}` : '', desc && desc.toUpperCase() !== form ? desc.toLowerCase() : ''].filter(Boolean).join(', ');
      out.push({ date, form, title: `${form} filed ${date}${extra ? ` (${extra})` : ''}`, url });
    }
  }
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { name: String(sub.name), id: `CIK ${Number(cik)}`, tickers: (sub.tickers ?? []) as string[], filings: out, source: 'SEC EDGAR', sourceUrl: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=&dateb=&owner=include&count=40` };
}

// ---------------------------------------------------------------- Companies House

const decode = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const CH_MAX_PAGES = 120;
const CH_BATCH = 4;
const MON: Record<string, string> = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };

async function companiesHouse(number: string, title: string, period: Period, forms: FormFilter[]) {
  const want = forms.map((f) => f.ch).filter((r): r is RegExp => r !== null);
  const out: Filing[] = [];
  // The register's website filters by category only in the browser, so a company that files share buybacks
  // daily (hundreds of filings a year) is paged through: 25 rows a page, read CH_BATCH pages at a time, newest
  // first, until a page reaches back past the period. CH_MAX_PAGES bounds one answer; reaching it is an error,
  // never a silent undercount.
  const fetchPage = async (page: number): Promise<string | null> => {
    let res: Response;
    try {
      res = await fetch(`${CH}/company/${number}/filing-history?page=${page}`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; truvian-filings/1.0; +https://truvian.xyz)' }, signal: AbortSignal.timeout(20_000) });
    } catch (err) { throw new FilingUpstreamError(`Companies House did not answer: ${err instanceof Error ? err.message : String(err)}`); }
    if (res.status === 404) return null;
    if (!res.ok) throw new FilingUpstreamError(`Companies House answered HTTP ${res.status}`);
    return res.text();
  };
  let reachedEnd = false;
  for (let first = 1; first <= CH_MAX_PAGES && !reachedEnd; first += CH_BATCH) {
    const htmls = await Promise.all(Array.from({ length: Math.min(CH_BATCH, CH_MAX_PAGES - first + 1) }, (_, i) => fetchPage(first + i)));
    for (const html of htmls) {
    if (reachedEnd) break;
    if (html === null) { reachedEnd = true; break; }
    const table = /<table id="fhTable"[\s\S]*?<\/table>/.exec(html)?.[0] ?? '';
    const rows = [...table.matchAll(/<tr>\s*<td class="nowrap">\s*([\s\S]*?)<\/td>\s*<td class="filing-type[^"]*">\s*([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>([\s\S]*?)<\/tr>/g)];
    if (!rows.length) { reachedEnd = true; break; }
    let older = false;
    for (const r of rows) {
      const dm = /(\d{1,2}) (\w{3}) (\d{4})/.exec(decode(r[1]!));
      if (!dm) continue;
      const date = `${dm[3]}-${MON[dm[2]!]}-${dm[1]!.padStart(2, '0')}`;
      if (date < period.from) { older = true; continue; }
      if (date > period.to) continue;
      const type = decode(r[2]!);
      if (want.length && !want.some((re) => re.test(type))) continue;
      const desc = decode(r[3]!.replace(/<span class="govuk-visually-hidden">[\s\S]*?<\/span>/g, ''));
      const href = /href="(\/company\/[^"]+\/document\?format=pdf)/.exec(r[4]!)?.[1];
      out.push({ date, form: type, title: `${type} filed ${date}: ${desc}`.slice(0, 220), url: href ? `${CH}${href.replace(/&amp;/g, '&')}` : `${CH}/company/${number}/filing-history` });
    }
    if (older) reachedEnd = true;
    }
  }
  if (!reachedEnd) throw new FilingUpstreamError(`Companies House filing history of ${number} is longer than ${CH_MAX_PAGES * 25} filings back to ${period.from}; ask for a shorter or more recent period`);
  return { name: title, id: `Companies House ${number}`, tickers: [] as string[], filings: out, source: 'UK Companies House', sourceUrl: `${CH}/company/${number}/filing-history` };
}

async function resolveUk(name: string): Promise<{ number: string; title: string } | null> {
  const num = ukCompanyNumber(name.replace(/^(?:uk|gb)\s+/i, ''));
  if (num && /\d{6}/.test(num)) {
    const r = await companiesHouseById(num);
    if (r) return { number: r.registration_id, title: r.legal_name };
  }
  const rows = await companiesHouseByName(name);
  const exact = rows.find((r) => r.status !== 'not read' && compareNames(name, r.legal_name) !== 'different');
  return exact ? { number: exact.registration_id, title: exact.legal_name } : null;
}

// ---------------------------------------------------------------- answer

const UK_HINT = /\b(plc|ltd|limited|llp|companies house|uk|united kingdom|england|scotland|wales)\b|^\s*(?:[A-Z]{2}\d{6}|\d{7,8})\s*$/i;

/** An ASX read error is reported through the filings miner's own error classes (400 / 404 / 502). */
function asFilingError(err: unknown): never {
  if (err instanceof LiveInputError) throw new FilingInputError(err.message);
  if (err instanceof LiveNotFoundError) throw new FilingNotFoundError(err.message);
  if (err instanceof LiveUpstreamError) throw new FilingUpstreamError(err.message);
  throw err;
}

export async function monitorFilings(entityRaw: string, periodRaw: string, questionRaw = '') {
  // ASX markers written in the entity ("ASX:WOW", "WOW.AX", "Woolworths Group (ASX:WOW)") are read first; every
  // other entity is split exactly as before.
  const mention = parseAsxMentions(entityRaw, questionRaw);
  let split: ReturnType<typeof splitEntity>;
  try {
    split = mention.marked && mention.cleaned && mention.cleaned !== entityRaw ? splitEntity(mention.cleaned) : splitEntity(entityRaw);
  } catch (err) {
    // "ASX:WOW 8-K": once the code is set aside only the form is left, so read the raw entity for the forms.
    if (mention.code && err instanceof FilingInputError) split = splitEntity(entityRaw);
    else throw err;
  }
  const nameRaw = split.name;
  const ticker = split.ticker;
  const cik = split.cik;
  // A form named only in the verbatim question ("How many 8-K filings did Amcor file...") still filters the count.
  const forms = split.forms.length ? split.forms : formsIn(questionRaw);
  const name = nameRaw || ticker || `CIK ${cik}`;
  const period = parsePeriod(periodRaw.trim() || questionRaw);
  const ukOnlyForms = forms.length > 0 && forms.every((f) => f.sec === null);
  const secOnlyForms = forms.length > 0 && forms.every((f) => f.ch === null);
  const ukFirst = !cik && !secOnlyForms && (ukOnlyForms || UK_HINT.test(entityRaw) || UK_HINT.test(name));

  // ---- ASX announcements (src/filings/asx.ts): codes (WOW, ASX:WOW, WOW.AX), names given with the code,
  // and company names that resolve to an ASX listing when the request mentions ASX/Australia or when no SEC
  // filer matches. SEC EDGAR and UK Companies House keep their behaviour for every other entity.
  const usMarked = /\(\s*(?:NASDAQ|NYSE(?:\s*American)?|AMEX|ARCA|OTC|ticker|symbol)\s*:/i.test(entityRaw);
  const asxAllowed = !cik && !secOnlyForms && !ukOnlyForms;
  const tryAsx = async (opts: { explicit: boolean; allowCode: boolean; allowName: boolean }) => {
    if (!asxAllowed && !(opts.explicit && (mention.code !== null || ticker !== undefined))) return null;
    try {
      const plan: AsxPlan | null = await planAsx({
        code: opts.explicit ? mention.code : null,
        ticker: opts.explicit && !usMarked ? ticker ?? null : null,
        name: nameRaw,
        mentionsAsx: mention.mentionsAsx,
        secOnlyForms,
        allowName: opts.allowName,
        allowCode: opts.allowCode && asxAllowed,
      });
      if (!plan) return null;
      return await monitorAsxFilings({ plan, period, question: questionRaw, entityRaw, formLabels: forms.map((f) => f.label) });
    } catch (err) { return asFilingError(err); }
  };
  const asxFirst = await tryAsx({ explicit: true, allowCode: true, allowName: mention.mentionsAsx && !secOnlyForms });
  if (asxFirst) return asxFirst;

  let res: Awaited<ReturnType<typeof edgar>> | null = null;
  // A register that has no such filer is not an answer: the other register is tried next.
  const orNull = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch (err) { if (err instanceof FilingNotFoundError) return null; throw err; } };
  const tryEdgar = async () => { const c = await resolveCik(cik ?? ticker ?? name); return c ? orNull(edgar(c.cik, period, forms)) : null; };
  const tryUk = async () => { const u = await resolveUk(name.replace(/\b(uk|united kingdom)\b/gi, '').trim() || name); return u ? companiesHouse(u.number, u.title, period, forms) : null; };
  // No SEC filer (or EDGAR could not be read): a company name may still be an ASX listing ("Qantas", "Medibank",
  // "Woolworths Group"). Companies House is the last register tried for such names.
  const asxFallback = async () => (asxAllowed ? tryAsx({ explicit: false, allowCode: true, allowName: true }) : null);
  let edgarErr: FilingUpstreamError | null = null;
  let asxTried = false;
  for (const run of ukFirst ? [tryUk, tryEdgar] : [tryEdgar, tryUk]) {
    if ((ukOnlyForms && run === tryEdgar) || (secOnlyForms && run === tryUk)) continue;
    try {
      res = await run();
    } catch (err) {
      if (run === tryEdgar && err instanceof FilingUpstreamError) { edgarErr = err; res = null; }
      else throw err;
    }
    if (res) break;
    if (run === tryEdgar) {
      asxTried = true;
      const a = await asxFallback();
      if (a) return a;
      if (edgarErr) throw edgarErr;
    }
  }
  if (!res && !asxTried) {
    const a = await asxFallback();
    if (a) return a;
  }
  if (!res) throw new FilingNotFoundError(mention.mentionsAsx
    ? `no ASX-listed company, SEC filer or UK company matches "${name}"; give the exact legal name, an ASX code (e.g. WOW), a ticker, an SEC CIK or a Companies House number`
    : `no SEC filer or UK company matches "${name}"; give the exact legal name, a ticker, an SEC CIK or a Companies House number`);

  const shown = res.filings.slice(0, LIST_MAX);
  const latest = res.filings[0];
  const countByForm = new Map<string, number>();
  for (const f of res.filings) countByForm.set(f.form, (countByForm.get(f.form) ?? 0) + 1);
  const formName = (f: string) => (/^\d+(\/A)?$/.test(f) ? `Form ${f}` : f);
  const mix = [...countByForm.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([f, n]) => `${n} ${formName(f)}`).join(', ');
  const what = forms.length ? `${forms.map((f) => f.label.replace(/\s*\(.*\)$/, '').replace(/(report|statement|change)s$/, '$1')).join(' or ')} filings` : 'filings';

  const answer = res.filings.length
    ? `${res.name} (${res.id}${res.tickers.length ? `, ${res.tickers.join('/')}` : ''}) made ${res.filings.length} ${res.filings.length === 1 ? what.replace(/s$/, '') : what} on ${res.source} from ${period.from} to ${period.to}${period.assumed ? ' (the last 12 months, as no period was given)' : ''}. By form: ${mix}. Latest: ${latest!.title}, ${latest!.url}. Filing dates are the dates the regulator accepted the filing.`
    : `${res.name} (${res.id}) made no ${what} on ${res.source} from ${period.from} to ${period.to}.`;

  return {
    answer,
    brief: `${res.filings.length} ${forms.length ? forms[0]!.label.split(' ')[0] : ''} filings, ${period.label}`.replace(/\s+/g, ' ').slice(0, 80),
    entity: res.name,
    identifier: res.id,
    filing_count: res.filings.length,
    filings: shown.map((f) => f.title),
    urls: shown.map((f) => f.url),
    forms: forms.map((f) => f.label),
    period: { from: period.from, to: period.to, label: period.label, assumed: period.assumed },
    latest: latest ? { date: latest.date, form: latest.form, url: latest.url } : null,
    source: res.source,
    source_url: res.sourceUrl,
  };
}
