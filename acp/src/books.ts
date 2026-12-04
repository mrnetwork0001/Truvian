/**
 * The books of Truvian's ACP businesses (use cases #55 and #56): one line per
 * job, with what the customer paid, what fulfilling it cost (Telegraph answers,
 * the agent model, specialists hired on ACP) and the margin, and how the job
 * went (outcome, latency). Amounts paid and received come from the job's
 * transactions on chain (onchain.ts) when they could be read.
 *
 * Model cost is priced only for models with a published list price here;
 * otherwise the tokens are counted and the cost is left null, never guessed.
 */

export type Outcome = 'completed' | 'rejected' | 'expired' | 'failed' | 'timeout';

export interface CostLine {
  telegraphUsd: number;
  telegraphAnswers: number;
  modelTokens: number;
  modelUsd: number | null;
  model: string | null;
  /** Specialists hired on ACP for this job, at what they were paid */
  subcontractUsd: number;
}

export interface BookLine extends CostLine {
  useCase: '#55' | '#56';
  offering: string;
  jobId: string;
  customer: string;
  provider: string;
  /** Who the customer and provider are, in words ("Truvian Demo Buyer, our own test customer") */
  labels: { customer: string; provider: string };
  /** The price set on the job */
  priceUsd: number;
  /** From the chain: what the customer funded, what the provider received, ACP's fee */
  fundedUsd: number | null;
  receivedUsd: number | null;
  acpFeeUsd: number | null;
  /** A pass-through budget the customer forwarded for specialists, and what was returned unspent */
  passThroughUsd: number;
  returnedUsd: number;
  outcome: Outcome;
  /** Job created to delivery submitted, and to settlement */
  deliveryMs: number | null;
  settleMs: number | null;
  /** Revenue the provider keeps (received, or price when the chain could not be read) minus every cost above */
  marginUsd: number;
  txs: Array<{ step: string; tx: string; url: string }>;
  note: string;
  at: string;
}

/** Published list prices, USD per million tokens */
export const MODEL_PRICES: Record<string, { inUsdPerM: number; outUsdPerM: number; source: string }> = {
  'tencent/hy4': { inUsdPerM: 0.417, outUsdPerM: 1.2505, source: 'OpenRouter list price for tencent/hy4, read 30 Nov 2026 (src/econ/providers.ts)' },
};

export function modelCost(model: string | null | undefined, promptTokens: number | null | undefined, completionTokens: number | null | undefined): number | null {
  if (!model) return null;
  const p = MODEL_PRICES[model];
  if (!p || promptTokens == null || completionTokens == null) return null;
  return r6((promptTokens * p.inUsdPerM + completionTokens * p.outUsdPerM) / 1e6);
}

export const r6 = (n: number) => Number(n.toFixed(6));

export const zeroCost = (): CostLine => ({ telegraphUsd: 0, telegraphAnswers: 0, modelTokens: 0, modelUsd: 0, model: null, subcontractUsd: 0 });

export function addCost(a: CostLine, b: Partial<CostLine>): CostLine {
  return {
    telegraphUsd: r6(a.telegraphUsd + (b.telegraphUsd ?? 0)),
    telegraphAnswers: a.telegraphAnswers + (b.telegraphAnswers ?? 0),
    modelTokens: a.modelTokens + (b.modelTokens ?? 0),
    modelUsd: a.modelUsd === null || b.modelUsd === null ? null : r6(a.modelUsd + (b.modelUsd ?? 0)),
    model: a.model ?? b.model ?? null,
    subcontractUsd: r6(a.subcontractUsd + (b.subcontractUsd ?? 0)),
  };
}

/** The margin the provider keeps: what it received for its own work less its costs. A pass-through is not revenue. */
export function marginOf(l: Pick<BookLine, 'outcome' | 'priceUsd' | 'receivedUsd' | 'passThroughUsd' | 'returnedUsd'> & CostLine): number {
  const fee = l.outcome === 'completed' ? (l.receivedUsd ?? l.priceUsd) : 0;
  const passKept = r6(l.passThroughUsd - l.returnedUsd);
  return r6(fee + passKept - l.telegraphUsd - (l.modelUsd ?? 0) - l.subcontractUsd);
}

export interface BooksSummary {
  jobs: number;
  completed: number;
  failed: number;
  /** completed / jobs */
  reliabilityPct: number | null;
  customerSpendUsd: number;
  revenueUsd: number;
  acpFeesUsd: number;
  telegraphUsd: number;
  telegraphAnswers: number;
  modelUsd: number;
  modelTokens: number;
  subcontractUsd: number;
  marginUsd: number;
  marginPct: number | null;
  meanDeliveryMs: number | null;
  maxDeliveryMs: number | null;
}

export function summarize(lines: BookLine[]): BooksSummary {
  const done = lines.filter((l) => l.outcome === 'completed');
  // What the customer is out of pocket: the escrow it released (a rejected job's escrow is refunded) and any pass-through not returned
  const spend = lines.reduce((t, l) => t + (l.outcome === 'completed' ? (l.fundedUsd ?? l.priceUsd) : 0) + l.passThroughUsd - l.returnedUsd, 0);
  const revenue = done.reduce((t, l) => t + (l.receivedUsd ?? l.priceUsd), 0);
  const margin = lines.reduce((t, l) => t + l.marginUsd, 0);
  const lat = lines.map((l) => l.deliveryMs).filter((x): x is number => x !== null);
  return {
    jobs: lines.length,
    completed: done.length,
    failed: lines.length - done.length,
    reliabilityPct: lines.length ? Number(((done.length / lines.length) * 100).toFixed(1)) : null,
    customerSpendUsd: r6(spend),
    revenueUsd: r6(revenue),
    acpFeesUsd: r6(done.reduce((t, l) => t + (l.acpFeeUsd ?? 0), 0)),
    telegraphUsd: r6(lines.reduce((t, l) => t + l.telegraphUsd, 0)),
    telegraphAnswers: lines.reduce((t, l) => t + l.telegraphAnswers, 0),
    modelUsd: r6(lines.reduce((t, l) => t + (l.modelUsd ?? 0), 0)),
    modelTokens: lines.reduce((t, l) => t + l.modelTokens, 0),
    subcontractUsd: r6(lines.reduce((t, l) => t + l.subcontractUsd, 0)),
    marginUsd: r6(margin),
    marginPct: revenue > 0 ? Number(((margin / revenue) * 100).toFixed(1)) : null,
    meanDeliveryMs: lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null,
    maxDeliveryMs: lat.length ? Math.max(...lat) : null,
  };
}
