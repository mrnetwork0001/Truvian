/**
 * Mission 15 (Consumer Automation): a purchase agent that acts only on a
 * verified price and stock within the user's budget.
 *
 * For one goal (a store, a product variant, a budget) the agent:
 *  1. buys LIVE_SHELF_PRICE_GENERAL and SKU_IN_STOCK_GENERAL through Telegraph,
 *     one routed ask each (the node picks the miner);
 *  2. buys a second opinion on each from a different, named miner (pinned);
 *  3. reads the retailer's own public product feed itself;
 *  4. decides with fixed rules (decide(), below) and, only when every rule
 *     passes, prepares a DRY-RUN checkout: the cart link it would open. It
 *     never opens it, never places an order, and a real purchase would still
 *     need the user's explicit approval.
 *
 * Rules (set before any run; never tuned to one):
 *  - the retailer page must be readable and name the exact variant;
 *  - price: at least one bought answer within 1% of the retailer price in the
 *    same currency, and no bought answer outside it (a disagreeing answer is a
 *    wrong answer: the agent holds rather than pick a side);
 *  - stock: at least one bought answer that agrees with the retailer page, and
 *    none that contradicts it; the page must say available;
 *  - the retailer price must be within the budget;
 *  - the page is read again just before the checkout step; any change in
 *    price or availability since the first read holds the purchase (stale).
 * A null or unreadable answer is "unanswered", not a contradiction; it simply
 * does not count towards verification.
 */
import type { Bought, Buyer } from '../treasury/buyer.js';
import { num } from '../treasury/buyer.js';
import { knownIssue, type KnownIssue } from '../consumerCheck/trust.js';
import { readStore, type StoreRead } from './store.js';

export interface Goal {
  /** Short id for the run file */
  id: string;
  label: string;
  store: string;
  handle: string;
  variantId: string;
  budget: number;
  currency: string;
  /** Miners asked for the second opinion, in order of preference (catalog ids); the first that is not the routed miner is used */
  priceSecond: string[];
  stockSecond: string[];
}

export type Check = 'agrees' | 'wrong' | 'unanswered';

export interface AnswerCheck {
  key: string;
  kind: 'price' | 'stock';
  route: 'routed' | 'pinned';
  minerId: string | null;
  minerName: string | null;
  answered: number | boolean | null;
  currency: string | null;
  echoedProduct: string | null;
  check: Check;
  why: string;
  knownIssue: KnownIssue | null;
  signal: string | null;
  receipt: string | null;
  costUsd: number | null;
  latencyMs: number;
}

export type Action = 'DRY_RUN_CHECKOUT' | 'HOLD';

export interface Decision {
  action: Action;
  reasons: string[];
  priceVerified: boolean;
  stockVerified: boolean;
  withinBudget: boolean | null;
  /** The cart link a real checkout would open. Never opened by this agent. */
  dryRunCartUrl: string | null;
}

const TRUE_WORDS = ['true', 'yes', 'in stock', 'in_stock', 'available', '1'];
const FALSE_WORDS = ['false', 'no', '0', 'out of stock', 'out_of_stock', 'unavailable', 'sold out'];

/** An in_stock field as the schema's true_when/false_when lists read it. Pure. */
export function stockValue(raw: unknown): boolean | null {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1 ? true : raw === 0 ? false : null;
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (TRUE_WORDS.includes(s)) return true;
  if (FALSE_WORDS.includes(s)) return false;
  return null;
}

const PRICE_TOLERANCE = 0.01;

/** One bought answer checked against the retailer page. Pure. */
export function checkAnswer(b: Bought, kind: 'price' | 'stock', store: StoreRead, goal: Goal): AnswerCheck {
  const base = {
    key: b.key, kind, route: (b.pinnedTo ? 'pinned' : 'routed') as 'pinned' | 'routed',
    minerId: b.minerId, minerName: b.minerName, knownIssue: knownIssue(b.minerId, b.intent),
    signal: b.signal, receipt: b.receipt, costUsd: b.costUsd, latencyMs: b.latencyMs,
    echoedProduct: typeof b.fields?.product === 'string' ? b.fields.product : typeof b.fields?.sku === 'string' ? b.fields.sku : null,
  };
  if (kind === 'price') {
    const price = b.ok ? num(b.fields, 'price') : null;
    const currency = typeof b.fields?.currency === 'string' ? b.fields.currency.trim().toUpperCase() : null;
    if (price === null) return { ...base, answered: null, currency, check: 'unanswered', why: b.ok ? 'no price in the answer' : (b.error ?? 'no answer') };
    if (!store.ok || !store.variant) return { ...base, answered: price, currency, check: 'unanswered', why: 'the retailer page could not be read, so the answer cannot be checked' };
    if (currency && currency !== goal.currency) return { ...base, answered: price, currency, check: 'wrong', why: `answered in ${currency}; the store prices in ${goal.currency}` };
    const dev = Math.abs(price - store.variant.price) / store.variant.price;
    return dev <= PRICE_TOLERANCE
      ? { ...base, answered: price, currency, check: 'agrees', why: `${price} vs the retailer's ${store.variant.price}` }
      : { ...base, answered: price, currency, check: 'wrong', why: `${price} vs the retailer's ${store.variant.price} (${(dev * 100).toFixed(1)}% off)` };
  }
  const inStock = b.ok ? stockValue(b.fields?.in_stock) : null;
  if (inStock === null) return { ...base, answered: null, currency: null, check: 'unanswered', why: b.ok ? 'in_stock is null or unreadable' : (b.error ?? 'no answer') };
  if (!store.ok || !store.variant) return { ...base, answered: inStock, currency: null, check: 'unanswered', why: 'the retailer page could not be read, so the answer cannot be checked' };
  return inStock === store.variant.available
    ? { ...base, answered: inStock, currency: null, check: 'agrees', why: `in_stock ${inStock}, as the retailer page says` }
    : { ...base, answered: inStock, currency: null, check: 'wrong', why: `in_stock ${inStock}; the retailer page says available=${store.variant.available}` };
}

/** The decision from the checks and the two retailer reads. Pure. */
export function decide(goal: Goal, first: StoreRead, recheck: StoreRead | null, checks: AnswerCheck[]): Decision {
  const reasons: string[] = [];
  const price = checks.filter((c) => c.kind === 'price');
  const stock = checks.filter((c) => c.kind === 'stock');
  const priceVerified = price.some((c) => c.check === 'agrees') && !price.some((c) => c.check === 'wrong');
  const stockVerified = stock.some((c) => c.check === 'agrees') && !stock.some((c) => c.check === 'wrong');
  let withinBudget: boolean | null = null;
  if (!first.ok || !first.variant) {
    reasons.push(`the retailer page could not be read (${first.error ?? 'no variant'}), so nothing can be verified`);
  } else {
    withinBudget = first.variant.price <= goal.budget;
    if (!withinBudget) reasons.push(`over budget: the retailer price is ${goal.currency} ${first.variant.price.toFixed(2)}, the budget ${goal.currency} ${goal.budget.toFixed(2)}`);
    if (!first.variant.available) reasons.push('out of stock: the retailer page says this variant is not available');
  }
  for (const c of [...price, ...stock].filter((x) => x.check === 'wrong')) {
    reasons.push(`wrong ${c.kind} answer from miner ${c.minerId ?? '?'} (${c.route}): ${c.why}`);
  }
  if (!price.some((c) => c.check === 'agrees')) reasons.push('price unverified: no bought price answer matches the retailer page');
  if (!stock.some((c) => c.check === 'agrees')) reasons.push('stock unverified: no bought stock answer matches the retailer page');
  if (first.ok && first.variant && recheck) {
    if (!recheck.ok || !recheck.variant) reasons.push(`stale: the retailer page could not be re-read before checkout (${recheck.error ?? 'no variant'})`);
    else if (recheck.variant.price !== first.variant.price || recheck.variant.available !== first.variant.available) {
      reasons.push(`stale: between reads the retailer page changed (price ${first.variant.price} -> ${recheck.variant.price}, available ${first.variant.available} -> ${recheck.variant.available})`);
    }
  }
  const act = reasons.length === 0 && priceVerified && stockVerified && withinBudget === true && !!recheck;
  return {
    action: act ? 'DRY_RUN_CHECKOUT' : 'HOLD',
    reasons: act ? ['price and stock verified by the retailer page and at least one bought answer each, none contradicting; within budget; unchanged at re-read'] : reasons,
    priceVerified, stockVerified, withinBudget,
    dryRunCartUrl: act ? `https://${goal.store}/cart/${goal.variantId}:1` : null,
  };
}

export interface GoalRun {
  goal: Goal;
  productUrl: string;
  startedAt: string;
  store: StoreRead;
  recheck: StoreRead | null;
  checks: AnswerCheck[];
  decision: Decision;
  costUsd: number;
  latencyMs: number;
  /** A real purchase also needs this; the agent never sets it */
  userApproval: 'not requested: dry run only';
}

export interface Deps {
  readStore?: typeof readStore;
}

/** One goal end to end. Asks go through `buyer` (budget-capped). Never throws. */
export async function runGoal(goal: Goal, buyer: Buyer, deps: Deps = {}): Promise<GoalRun> {
  const read = deps.readStore ?? readStore;
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const productUrl = `https://${goal.store}/products/${goal.handle}?variant=${goal.variantId}`;
  const priceParams = { product: productUrl, store: goal.store };
  const stockParams = { sku: productUrl, retailer: goal.store };
  const [store, priceRouted, stockRouted] = await Promise.all([
    read(goal.store, goal.handle, goal.variantId),
    buyer.ask(`${goal.id}-price-routed`, `${goal.label}: shelf price`, 'LIVE_SHELF_PRICE_GENERAL', priceParams),
    buyer.ask(`${goal.id}-stock-routed`, `${goal.label}: in stock?`, 'SKU_IN_STOCK_GENERAL', stockParams),
  ]);
  // Second opinion: the preferred miners in order, skipping the one the node routed to;
  // a failed pinned ask moves on to the next, so at most one answered second opinion each.
  const second = async (kind: 'price' | 'stock', prefs: string[], routed: string | null): Promise<Bought[]> => {
    const out: Bought[] = [];
    for (const m of prefs.filter((p) => p !== routed)) {
      const b = kind === 'price'
        ? await buyer.askPinned(`${goal.id}-price-pinned-${m}`, `${goal.label}: shelf price, second opinion`, m, 'LIVE_SHELF_PRICE_GENERAL', priceParams)
        : await buyer.askPinned(`${goal.id}-stock-pinned-${m}`, `${goal.label}: in stock?, second opinion`, m, 'SKU_IN_STOCK_GENERAL', stockParams);
      out.push(b);
      if (b.ok) break;
    }
    return out;
  };
  const [priceSecond, stockSecond] = await Promise.all([
    second('price', goal.priceSecond, priceRouted.minerId),
    second('stock', goal.stockSecond, stockRouted.minerId),
  ]);
  const checks = [
    checkAnswer(priceRouted, 'price', store, goal),
    ...priceSecond.map((b) => checkAnswer(b, 'price', store, goal)),
    checkAnswer(stockRouted, 'stock', store, goal),
    ...stockSecond.map((b) => checkAnswer(b, 'stock', store, goal)),
  ];
  // Re-read the page just before the checkout step: the answers took seconds to buy.
  const recheck = store.ok ? await read(goal.store, goal.handle, goal.variantId) : null;
  const decision = decide(goal, store, recheck, checks);
  const costUsd = Number(checks.reduce((s, c) => s + (c.costUsd ?? 0), 0).toFixed(6));
  return { goal, productUrl, startedAt, store, recheck, checks, decision, costUsd, latencyMs: Date.now() - t0, userApproval: 'not requested: dry run only' };
}
