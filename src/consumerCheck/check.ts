/**
 * Mission 07 (Consumer Platform): an in-product check of a claim, a link or a
 * product listing, showing a verdict with its Telegraph evidence and its price.
 *
 * What it buys (exact live intent names and params, read from
 * GET /engine/v1/intents/<name> on 2026-12-01):
 *  - claim:   FACT_CHECK_GENERAL {claim}, routed, plus one pinned second
 *             opinion from a miner that cites sources;
 *  - url:     URL_SCAN_VERDICT {url} and URL_SAFE_GENERAL {url}, routed;
 *  - product: PRODUCT_AUTHENTICITY_GENERAL {product}, routed, and, when the
 *             listing states a price at a Shopify store, LIVE_SHELF_PRICE_GENERAL
 *             {product, store}, routed.
 * What it reads itself (free, independent of every miner):
 *  - url:     Truvian's own link lookup, the code behind miner 7068 run
 *             locally (Quad9 and Cloudflare protective DNS, the
 *             Phishing.Database ACTIVE lists, Feodo Tracker, Spamhaus DROP).
 *             OpenPhish was dropped on 2026-12-24: its terms require consent
 *             for commercial use;
 *  - product: the store's own public product feed (/products/<handle>.js).
 *
 * The verdict is fixed rules (verdict*() below), never a model. It refuses a
 * confident verdict when evidence is missing: a fact-check answer counts only
 * if it names at least one source URL and its miner has no known issue on that
 * intent; one usable answer is "tentative"; usable answers that disagree are
 * "disputed"; none is "unknown". A link with no warning is never called safe.
 */
import type { Bought, Buyer } from '../treasury/buyer.js';
import { num } from '../treasury/buyer.js';
import { readStore, type StoreRead } from '../shopper/store.js';
import { knownIssue, type KnownIssue } from './trust.js';
import { urlScanVerdict, type UrlScanAnswer } from '../live/urlscan.js';

export type CheckInput =
  | { kind: 'claim'; id: string; text: string }
  | { kind: 'url'; id: string; url: string }
  | { kind: 'product'; id: string; listing: string; price?: number; currency?: string; shopify?: { store: string; handle: string; variantId: string } };

export type Confidence = 'confident' | 'tentative' | 'disputed' | 'unknown';

export interface Evidence {
  key: string;
  intent: string;
  route: 'routed' | 'pinned';
  minerId: string | null;
  minerName: string | null;
  /** The answer's fields, as the node returned them */
  answer: Record<string, unknown> | null;
  sources: string[];
  usable: boolean;
  /** Why the answer does not count towards the verdict, when it does not */
  notUsable: string | null;
  knownIssue: KnownIssue | null;
  signal: string | null;
  receipt: string | null;
  costUsd: number | null;
  latencyMs: number;
  error: string | null;
}

export interface Independent {
  name: string;
  url: string;
  readAt: string;
  ok: boolean;
  finding: string;
}

export interface Verdict {
  label: string;
  confidence: Confidence;
  why: string[];
}

export interface CheckResult {
  input: CheckInput;
  checkedAt: string;
  verdict: Verdict;
  evidence: Evidence[];
  independent: Independent[];
  /** What the Telegraph answers were billed, from their receipts */
  priceUsd: number;
  /** Asks made, each of which may be billed $0.01 even when it fails (bounties#241) */
  asks: number;
  latencyMs: number;
}

const URL_RE = /^https?:\/\/\S+$/i;

function sourcesOf(fields: Record<string, unknown> | null): string[] {
  const raw = fields?.sources ?? fields?.evidence;
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\s,]+/) : [];
  return list.map((s) => (typeof s === 'string' ? s.trim() : typeof s === 'object' && s && 'url' in s ? String((s as { url: unknown }).url) : '')).filter(Boolean);
}

export function evidenceFrom(b: Bought, usable: (b: Bought) => string | null): Evidence {
  const issue = knownIssue(b.minerId, b.intent);
  let notUsable = b.ok ? usable(b) : (b.error ?? 'no answer');
  if (!notUsable && issue) notUsable = `miner ${b.minerId} has a known issue on ${b.intent} (${issue.source})`;
  return {
    key: b.key, intent: b.intent, route: b.pinnedTo ? 'pinned' : 'routed', minerId: b.minerId, minerName: b.minerName,
    answer: b.fields, sources: sourcesOf(b.fields), usable: !notUsable, notUsable, knownIssue: issue,
    signal: b.signal, receipt: b.receipt, costUsd: b.costUsd, latencyMs: b.latencyMs, error: b.ok ? null : b.error,
  };
}

// ---------------------------------------------------------------- claims

const FALSE_SIDE = new Set(['false', 'mostly false', 'misleading']);
const TRUE_SIDE = new Set(['true', 'mostly true']);

/** -1 false side, +1 true side, 0 neither (Mixed, Unverified, missing). Pure. */
export function polarity(verdict: unknown): -1 | 0 | 1 {
  const v = typeof verdict === 'string' ? verdict.trim().toLowerCase() : '';
  return FALSE_SIDE.has(v) ? -1 : TRUE_SIDE.has(v) ? 1 : 0;
}

/** Reasoning that says the miner could not decide, whatever its verdict field says. */
const UNDECIDED = /\b(cannot|can ?not|could not|couldn't|unable to)\b[^.]{0,40}\b(determine|verify|confirm|establish)\b|evidence contract was not satisfied|insufficient evidence/i;

export function factUsable(b: Bought): string | null {
  if (polarity(b.fields?.verdict) === 0) return `verdict "${String(b.fields?.verdict ?? 'none')}" takes no side`;
  if (!sourcesOf(b.fields).some((s) => URL_RE.test(s))) return 'no source URL cited';
  const reasoning = typeof b.fields?.reasoning === 'string' ? b.fields.reasoning : '';
  if (UNDECIDED.test(reasoning)) return `verdict "${String(b.fields?.verdict)}" contradicts its own reasoning, which says it could not decide`;
  return null;
}

/** The claim verdict from the evidence. Pure. */
export function verdictClaim(ev: Evidence[]): Verdict {
  const usable = ev.filter((e) => e.usable);
  const sides = usable.map((e) => polarity(e.answer?.verdict));
  const ignored = ev.filter((e) => !e.usable).map((e) => `not counted: miner ${e.minerId ?? '?'} (${e.notUsable})`);
  if (usable.length === 0) return { label: 'Unknown: not enough evidence', confidence: 'unknown', why: ['no answer took a side with a cited source', ...ignored] };
  if (sides.some((s) => s > 0) && sides.some((s) => s < 0)) return { label: 'Disputed: sources disagree', confidence: 'disputed', why: usable.map((e) => `miner ${e.minerId}: ${String(e.answer?.verdict)}`).concat(ignored) };
  const side = sides[0]! < 0 ? 'false' : 'true';
  if (usable.length === 1) return { label: `Leans ${side} (one sourced answer)`, confidence: 'tentative', why: [`one answer, from miner ${usable[0]!.minerId}, rated it ${String(usable[0]!.answer?.verdict)} citing ${usable[0]!.sources.length} source(s)`, ...ignored] };
  return { label: `Likely ${side}`, confidence: 'confident', why: [`${usable.length} independent answers agree, each citing sources`, ...ignored] };
}

// ---------------------------------------------------------------- links

/** Truvian's own link lookup: the URL verdict code behind miner 7068, run locally (nothing is bought). */
export const LINK_CHECK_NAME = 'Truvian link lookup (Quad9 and Cloudflare protective DNS, Phishing.Database)';
export const LINK_CHECK_URL = 'https://github.com/mrnetwork0001/Truvian/blob/main/docs/cascade/url-verdict.md';

export interface LinkRead { readAt: string; ok: boolean; flagged: boolean; finding: string }

/** The lookup's reading of one URL as an Independent finding text. Pure. */
export function linkFinding(a: UrlScanAnswer): { flagged: boolean; finding: string } {
  if (!a.safe) return { flagged: true, finding: `flagged by ${a.flags.map((f) => f.name).join(', ')} (${a.sources_flagged} of ${a.sources_checked} sources checked)` };
  return { flagged: false, finding: `not flagged (${a.sources_checked} sources checked)` };
}

export async function readLinkCheck(url: string, scan: (u: string) => Promise<UrlScanAnswer> = urlScanVerdict): Promise<LinkRead> {
  const readAt = new Date().toISOString();
  try {
    const a = await scan(url);
    return { readAt: a.read_at || readAt, ok: true, ...linkFinding(a) };
  } catch (err) {
    return { readAt, ok: false, flagged: false, finding: `could not be read: ${err instanceof Error ? err.message : String(err)}` };
  }
}

function boolish(raw: unknown): boolean | null {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    if (['true', 'yes', 'safe', 'clean'].includes(s)) return true;
    if (['false', 'no', 'unsafe', 'malicious', 'phishing'].includes(s)) return false;
  }
  return null;
}

/** +1 the answer warns about the link, -1 it finds nothing, 0 no reading. Pure. */
export function urlWarning(intent: string, fields: Record<string, unknown> | null): -1 | 0 | 1 {
  if (!fields) return 0;
  if (intent === 'URL_SCAN_VERDICT') {
    const safe = boolish(fields.safe);
    return safe === null ? 0 : safe ? -1 : 1;
  }
  const v = typeof fields.verdict === 'string' ? fields.verdict.trim().toLowerCase() : '';
  if (v === 'malicious' || v === 'suspicious') return 1;
  if (v === 'safe') return -1;
  return 0;
}

export function urlUsable(b: Bought): string | null {
  return urlWarning(b.intent, b.fields) === 0 ? 'no safe/unsafe reading in the answer' : null;
}

/** The link verdict: Truvian's own lookup first, then the miners. Pure. */
export function verdictUrl(ev: Evidence[], feed: Independent | null): Verdict {
  const usable = ev.filter((e) => e.usable);
  const warns = usable.filter((e) => urlWarning(e.intent, e.answer) > 0);
  const clears = usable.filter((e) => urlWarning(e.intent, e.answer) < 0);
  const minerLine = usable.map((e) => `${e.intent} from miner ${e.minerId}: ${urlWarning(e.intent, e.answer) > 0 ? 'warns' : 'no warning'}`);
  if (feed?.ok && /^(listed|flagged)/.test(feed.finding)) {
    return { label: 'Dangerous: a known phishing or malware link', confidence: 'confident', why: [`${feed.name}: ${feed.finding} (read ${feed.readAt})`, ...minerLine, ...(clears.length ? [`${clears.length} bought answer(s) found no warning: the listing overrides them`] : [])] };
  }
  if (usable.length === 0) return { label: 'Unknown: no usable link check', confidence: 'unknown', why: ['no bought answer gave a reading', ...(feed ? [`${feed.name}: ${feed.finding}`] : [])] };
  if (warns.length && clears.length) return { label: 'Caution: checks disagree', confidence: 'disputed', why: minerLine };
  if (warns.length) return { label: warns.length > 1 ? 'Dangerous: flagged by several checks' : 'Caution: flagged by one check', confidence: warns.length > 1 ? 'confident' : 'tentative', why: minerLine };
  return { label: 'No warning found (not a guarantee of safety)', confidence: 'tentative', why: [...minerLine, ...(feed ? [`${feed.name}: ${feed.finding}`] : [])] };
}

// ---------------------------------------------------------------- products

export function authUsable(b: Bought): string | null {
  const v = typeof b.fields?.verdict === 'string' ? b.fields.verdict : '';
  if (!v || v === 'Inconclusive') return `verdict "${v || 'none'}" takes no side`;
  if (sourcesOf(b.fields).length === 0) return 'no evidence listed';
  return null;
}

export function priceUsable(b: Bought): string | null {
  return num(b.fields, 'price') === null ? 'no price in the answer' : null;
}

/** The listing verdict: the stated price against the store page and the bought price; authenticity only as context. Pure. */
export function verdictProduct(input: Extract<CheckInput, { kind: 'product' }>, ev: Evidence[], store: StoreRead | null): Verdict {
  const why: string[] = [];
  const price = ev.find((e) => e.intent === 'LIVE_SHELF_PRICE_GENERAL');
  const auth = ev.filter((e) => e.intent === 'PRODUCT_AUTHENTICITY_GENERAL');
  for (const a of auth) why.push(a.usable ? `authenticity from miner ${a.minerId}: ${String(a.answer?.verdict)} (context only: not checked against the item itself)` : `authenticity from miner ${a.minerId ?? '?'} not counted: ${a.notUsable}`);
  if (input.price === undefined) return { label: 'Unknown: the listing states no price to check', confidence: 'unknown', why };
  const stated = `${input.currency ?? ''} ${input.price.toFixed(2)}`.trim();
  const pagePrice = store?.ok && store.variant ? store.variant.price : null;
  const bought = price?.usable ? num(price.answer, 'price') : null;
  if (pagePrice !== null) why.push(`store page (${store!.url}, read ${store!.readAt}): ${pagePrice.toFixed(2)}, ${store!.variant!.available ? 'available' : 'not available'}`);
  if (price) why.push(price.usable ? `bought shelf price from miner ${price.minerId}: ${bought}` : `bought shelf price not counted: ${price.notUsable}`);
  const near = (a: number, b: number) => Math.abs(a - b) / b <= 0.01;
  if (pagePrice === null && bought === null) return { label: 'Unknown: the price could not be checked', confidence: 'unknown', why };
  if (pagePrice !== null && bought !== null && !near(bought, pagePrice)) return { label: `Price disputed: stated ${stated}`, confidence: 'disputed', why: [...why, 'the bought price and the store page disagree'] };
  const ref = pagePrice ?? bought!;
  const matches = near(input.price, ref);
  const both = pagePrice !== null && bought !== null;
  return {
    label: matches ? `Price confirmed: ${stated}` : `Price does not match: stated ${stated}, found ${ref.toFixed(2)}`,
    confidence: both ? 'confident' : 'tentative',
    why: [...why, both ? 'store page and bought answer agree' : 'one source only'],
  };
}

// ---------------------------------------------------------------- orchestration

export interface CheckDeps {
  readLinkCheck?: (url: string) => Promise<LinkRead>;
  readStore?: typeof readStore;
  /** Pinned second opinion for FACT_CHECK_GENERAL: preferred miners, in order */
  factSecond?: string[];
}

export const FACT_SECOND = ['7420', '4433']; // FactWire Fact Check, then LiveCert (sourced answers)

/** One check end to end. Never throws. */
export async function runCheck(input: CheckInput, buyer: Buyer, deps: CheckDeps = {}): Promise<CheckResult> {
  const t0 = Date.now();
  const checkedAt = new Date().toISOString();
  const bought: Bought[] = [];
  const independent: Independent[] = [];
  let verdict: Verdict;
  let evidence: Evidence[];
  if (input.kind === 'claim') {
    const routed = await buyer.ask(`${input.id}-fact`, 'fact check', 'FACT_CHECK_GENERAL', { claim: input.text });
    bought.push(routed);
    for (const m of (deps.factSecond ?? FACT_SECOND).filter((x) => x !== routed.minerId)) {
      const b = await buyer.askPinned(`${input.id}-fact-${m}`, 'fact check, second opinion', m, 'FACT_CHECK_GENERAL', { claim: input.text });
      bought.push(b);
      if (b.ok) break;
    }
    evidence = bought.map((b) => evidenceFrom(b, factUsable));
    verdict = verdictClaim(evidence);
  } else if (input.kind === 'url') {
    const [feed, scan, safe] = await Promise.all([
      (deps.readLinkCheck ?? readLinkCheck)(input.url),
      buyer.ask(`${input.id}-scan`, 'url scan', 'URL_SCAN_VERDICT', { url: input.url }),
      buyer.ask(`${input.id}-safe`, 'url safe', 'URL_SAFE_GENERAL', { url: input.url }),
    ]);
    bought.push(scan, safe);
    const feedEv: Independent = { name: LINK_CHECK_NAME, url: LINK_CHECK_URL, readAt: feed.readAt, ok: feed.ok, finding: feed.finding };
    independent.push(feedEv);
    evidence = bought.map((b) => evidenceFrom(b, urlUsable));
    verdict = verdictUrl(evidence, feedEv);
  } else {
    const asks: Array<Promise<Bought>> = [buyer.ask(`${input.id}-auth`, 'product authenticity', 'PRODUCT_AUTHENTICITY_GENERAL', { product: input.listing })];
    let storeP: Promise<StoreRead> | null = null;
    if (input.shopify && input.price !== undefined) {
      const s = input.shopify;
      const url = `https://${s.store}/products/${s.handle}?variant=${s.variantId}`;
      asks.push(buyer.ask(`${input.id}-price`, 'shelf price', 'LIVE_SHELF_PRICE_GENERAL', { product: url, store: s.store }));
      storeP = (deps.readStore ?? readStore)(s.store, s.handle, s.variantId);
    }
    bought.push(...(await Promise.all(asks)));
    const store = storeP ? await storeP : null;
    if (store) independent.push({ name: 'store product feed', url: store.url, readAt: store.readAt, ok: store.ok, finding: store.ok && store.variant ? `${store.variant.title} ${store.variant.price.toFixed(2)}, ${store.variant.available ? 'available' : 'not available'}` : `could not be read: ${store.error}` });
    evidence = bought.map((b) => evidenceFrom(b, b.intent === 'LIVE_SHELF_PRICE_GENERAL' ? priceUsable : authUsable));
    verdict = verdictProduct(input, evidence, store);
  }
  const priceUsd = Number(bought.reduce((s, b) => s + (b.costUsd ?? 0), 0).toFixed(6));
  return { input, checkedAt, verdict, evidence, independent, priceUsd, asks: bought.filter((b) => !b.error?.startsWith('not asked')).length, latencyMs: Date.now() - t0 };
}
