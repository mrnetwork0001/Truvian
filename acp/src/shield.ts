/**
 * Shield's commerce desks over HTTP, as Truvian's ACP agents use them.
 * Typed loosely on purpose: the memo is passed through as Shield signed it.
 */
import { shieldKey, shieldUrl } from './config.js';

export class ShieldError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${shieldUrl()}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${shieldKey()}` },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(6 * 60_000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ShieldError(res.status, `${path}: HTTP ${res.status} ${String(json.message ?? json.error ?? '')}`.trim());
  return json as T;
}

export interface Claim { kind: string; [k: string]: unknown }

export interface StoredWork<M> {
  id: string;
  memo: M;
  sha256: string;
  signature: string | null;
  signer: string | null;
  url: string;
}

export interface DiligenceMemo {
  kind: 'due-diligence';
  recommendation: 'PROCEED' | 'REVIEW' | 'DECLINE';
  recommendationRule: string;
  report: { summary: string; claims: Claim[] };
  findings: Array<{ rule: string; severity: string; title: string; detail: string }>;
  cost: { telegraphUsd: number; paidRequests: number };
}

export interface WorkMemo {
  kind: 'work-verification';
  verdict: 'ACCEPTED' | 'REJECTED' | 'INCOMPLETE' | 'REVIEW';
  verdictRule: string;
  checks: Array<{ index: number; status: string; title: string; detail: string }>;
  missing: Array<Record<string, unknown>>;
  malformed: Array<{ index: number; error: string }>;
  cost: { telegraphUsd: number; paidRequests: number };
}

export function diligence(subject: { entity: string; jurisdiction: string; wallets?: unknown[]; purpose?: string }): Promise<StoredWork<DiligenceMemo>> {
  return call('POST', '/api/diligence', subject);
}

export function verifyWork(req: { task: string; requirements: unknown[]; deliverable: { claims: unknown[] } | { text: string }; worker: string }): Promise<StoredWork<WorkMemo>> {
  return call('POST', '/api/verify-work', req);
}

export function book(memoId: string, priceUsd: number, acpJobId: string, network: string): Promise<unknown> {
  return call('POST', '/api/business/book', { memoId, priceUsd, acpJobId, network });
}

export interface IntelligenceAnswer {
  intent: string;
  params: Record<string, unknown>;
  ok: boolean;
  answer: Record<string, unknown> | null;
  fieldStatus: Record<string, string>;
  error: string | null;
  telegraph: { minerId: string | null; minerName: string | null; servedRank: number | null; costUsd: number | null; receipt: { hash?: string } | null; signalHash: string | null; signal: string | null; latencyMs: number };
}

/** One Telegraph answer to any intent, bought from Truvian's escrow (use case #07). */
export function intelligence(req: { intent: string; params: Record<string, unknown>; question?: string }): Promise<IntelligenceAnswer> {
  return call('POST', '/api/intelligence', req);
}

export function bookIntelligence(sale: { acpJobId: string; intent: string; priceUsd: number; telegraphUsd: number; minerId: string | null; telegraphReceipt: string | null; signalHash: string | null; network: string; payer: string | null; client: string | null }): Promise<unknown> {
  return call('POST', '/api/intelligence/book', sale);
}

export interface LlmUse { provider: string; model: string; calls: number; promptTokens: number | null; completionTokens: number | null; totalTokens: number | null }

export interface InvestigationMemo {
  kind: 'investigation';
  recommendation: 'PROCEED' | 'REVIEW' | 'DECLINE';
  recommendationRule: string;
  findings: Array<{ rule: string; severity: string; title: string; detail: string }>;
  case: { text: string } | { error: string } | null;
  llm: LlmUse | null;
  cost: { telegraphUsd: number; paidRequests: number; failedRequests: number; llmTokens: number | null };
}

/** Decision investigation (Tencent #01): the agent model reads the brief, Telegraph supplies the facts, rules decide. */
export function investigate(req: { brief: string; subject?: { entity: string; jurisdiction: string; purpose?: string } }): Promise<StoredWork<InvestigationMemo>> {
  return call('POST', '/api/investigate', req);
}

/** The verifier's memo, with the model's extraction when the delivery was prose. */
export type VerifiedWork = StoredWork<WorkMemo & { extraction: (LlmUse & { text: string }) | null; cost: { telegraphUsd: number; paidRequests: number; llmTokens: number | null } }>;

export const memoUrl = (id: string) => `${shieldUrl()}/api/work/${id}`;
