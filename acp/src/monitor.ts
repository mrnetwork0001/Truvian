/**
 * Counterparty monitoring, sold as a recurring service on ACP (Virtuals use
 * case #56, "Recurring Intelligence Businesses on ACP").
 *
 * A subscriber names the counterparties it depends on. Each period it opens
 * one ACP job (offering `counterpartyMonitoring`); Truvian buys the facts
 * fresh from Telegraph's ranked miners, compares them with what it delivered
 * to that subscriber last period, and delivers only what materially changed:
 * newly sanctioned, no longer active in the registry, a sanctions match on
 * another name, a registry answer for another entity. A change that needs
 * action is investigated (POST /api/investigate: the agent model reads the
 * brief, Telegraph supplies the facts, fixed rules decide) and the signed
 * memo goes with the finding. The comparison rules are the enterprise watch's
 * (src/shield/commerce/enterpriseWatch.ts), shared, not copied.
 *
 * What a period costs:
 *   sanctions screen   bought every period for every subject ($0.01)
 *   registry record    bought when the desk has none younger than
 *                      ACP_MONITOR_REGISTRY_HOURS (default 24 h) ($0.01)
 *   investigation      only for a change that needs action, and reused for
 *                      ACP_MONITOR_INVESTIGATION_DAYS (default 7) per subject
 * An answer bought in the last ACP_MONITOR_SHARE_MINUTES (default 30) serves
 * every subscriber watching the same company: the job that bought it carries
 * its cost, the others carry none. That sharing is where a monitoring desk's
 * margin comes from as subscribers grow.
 *
 * Pure parts (planning, the deliverable) are exported for tests; the network
 * parts take a `Buyer` so tests can stand one in.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { briefFor, events, snapshotFrom, type Snapshot, type WatchedCompany, type WatchEvent } from '../../src/shield/commerce/enterpriseWatch.js';
import { addCost, modelCost, zeroCost, type CostLine } from './books.js';
import type { IntelligenceAnswer, InvestigationMemo, StoredWork } from './shield.js';

export const MONITOR_OFFERING = process.env.ACP_MONITOR_OFFERING?.trim() || 'counterpartyMonitoring';

export const MONITOR_POLICY = {
  maxSubjects: 3,
  shareMs: Number(process.env.ACP_MONITOR_SHARE_MINUTES ?? 30) * 60_000,
  registryMaxAgeMs: Number(process.env.ACP_MONITOR_REGISTRY_HOURS ?? 24) * 3_600_000,
  investigationReuseMs: Number(process.env.ACP_MONITOR_INVESTIGATION_DAYS ?? 7) * 86_400_000,
} as const;

export interface MonitorRequest { subscriptionId: string; period: number; watch: WatchedCompany[] }

const ROLES = new Set(['supplier', 'customer', 'counterparty', 'competitor']);

/** The subscriber's requirement, checked; a string says what is wrong. Null when the job is not a monitoring job. */
export function monitorRequestOf(req: Record<string, unknown> | null): MonitorRequest | string | null {
  if (!req || !Array.isArray(req.watch)) return null;
  const subscriptionId = typeof req.subscriptionId === 'string' ? req.subscriptionId.trim() : '';
  if (!/^[A-Za-z0-9_.:-]{3,80}$/.test(subscriptionId)) return 'subscriptionId must be 3 to 80 letters, digits or _.:-';
  const period = Number(req.period);
  if (!Number.isInteger(period) || period < 1 || period > 100_000) return 'period must be a whole number from 1';
  if (req.watch.length < 1 || req.watch.length > MONITOR_POLICY.maxSubjects) return `watch must list 1 to ${MONITOR_POLICY.maxSubjects} counterparties`;
  const watch: WatchedCompany[] = [];
  for (const w of req.watch as Array<Record<string, unknown>>) {
    const company = typeof w?.entity === 'string' ? w.entity.trim() : typeof w?.company === 'string' ? w.company.trim() : '';
    const jurisdiction = typeof w?.jurisdiction === 'string' ? w.jurisdiction.trim() : '';
    if (company.length < 2 || company.length > 160) return 'each watched counterparty needs "entity", its legal name';
    if (jurisdiction.length < 2 || jurisdiction.length > 60) return `say where ${company} is registered: "jurisdiction"`;
    const role = typeof w.role === 'string' && ROLES.has(w.role) ? (w.role as WatchedCompany['role']) : 'counterparty';
    watch.push({ company, jurisdiction, role });
  }
  return { subscriptionId, period, watch };
}

// ---------------------------------------------------------------------------
// The desk's memory: facts per company, deliveries per subscription
// ---------------------------------------------------------------------------

export interface Fact { fields: Record<string, unknown> | null; at: number; jobId: string; evidence: Snapshot['evidence'][string] }
export interface DeskState {
  subjects: Record<string, { sanctions?: Fact; registry?: Fact; investigation?: { memoId: string; url: string; recommendation: string; at: number; kinds: string[] } }>;
  subscriptions: Record<string, { client: string; lastPeriod: number; snapshots: Snapshot[]; deliveredAt: number }>;
}

export const subjectKey = (w: { company: string; jurisdiction: string }) => `${w.company.toLowerCase().replace(/\s+/g, ' ')}|${w.jurisdiction.toLowerCase()}`;
export const subscriptionKey = (client: string, id: string) => `${client.toLowerCase()}:${id}`;

export function loadState(file: string): DeskState {
  try {
    const s = JSON.parse(readFileSync(file, 'utf8')) as DeskState;
    return { subjects: s.subjects ?? {}, subscriptions: s.subscriptions ?? {} };
  } catch {
    return { subjects: {}, subscriptions: {} };
  }
}

export function saveState(file: string, s: DeskState): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(s, null, 1));
}

/** Which facts this period must buy for a company, given what the desk already holds. Pure. */
export function plan(state: DeskState, w: WatchedCompany, now: number): { sanctions: boolean; registry: boolean } {
  const s = state.subjects[subjectKey(w)];
  const fresh = (f: Fact | undefined, maxAge: number) => !!f && f.fields !== null && now - f.at < maxAge;
  return {
    sanctions: !fresh(s?.sanctions, MONITOR_POLICY.shareMs),
    registry: !fresh(s?.registry, Math.max(MONITOR_POLICY.registryMaxAgeMs, MONITOR_POLICY.shareMs)),
  };
}

// ---------------------------------------------------------------------------
// Fulfilment
// ---------------------------------------------------------------------------

/** How the desk buys: Telegraph answers and investigations (Shield's internal routes in production). */
export interface Buyer {
  ask(intent: string, params: Record<string, unknown>, question: string): Promise<IntelligenceAnswer>;
  investigate(brief: string, subject: { entity: string; jurisdiction: string; purpose: string }): Promise<StoredWork<InvestigationMemo>>;
  memoUrl(id: string): string;
}

export interface MaterialChange extends WatchEvent { investigation: { memoId: string; url: string; recommendation: string; reused: boolean } | null }

export interface MonitorDeliverable {
  product: string;
  subscriptionId: string;
  period: number;
  /** True on a subscription's first delivery: the state found is the baseline, and only what already needs action is reported */
  baseline: boolean;
  comparedWithPeriod: number | null;
  materialChanges: MaterialChange[];
  /** Companies with nothing material to report this period */
  noChange: string[];
  /** One line per company, for the subscriber's records */
  status: Array<{ company: string; sanctioned: boolean | null; registryActive: boolean | null; legalName: string | null; sanctionsCheckedAt: string | null; registryCheckedAt: string | null }>;
  /** The Telegraph answers behind this period, each with its miner, escrow receipt and node signal; boughtByThisJob is false for an answer shared from another subscriber's job this period */
  evidence: Array<{ company: string; fact: 'sanctions' | 'registry'; boughtByThisJob: boolean; minerId: string | null; receipt: string | null; signal: string | null; costUsd: number | null; error: string | null }>;
  cost: CostLine;
  note: string;
}

const iso = (t: number | undefined) => (t ? new Date(t).toISOString() : null);

async function buyFact(buyer: Buyer, w: WatchedCompany, fact: 'sanctions' | 'registry', jobId: string): Promise<{ f: Fact; a: IntelligenceAnswer | null }> {
  const [intent, params, question] = fact === 'sanctions'
    ? ['SANCTIONS_SCREENING_MATCH_GENERAL', { name: w.company }, `Is ${w.company} on a sanctions list?`] as const
    : ['CORPORATE_REGISTRY_LOOKUP_GENERAL', { company: w.company, jurisdiction: w.jurisdiction }, `Registry record of ${w.company} (${w.jurisdiction})`] as const;
  let a: IntelligenceAnswer | null = null;
  let error: string | null = null;
  try {
    a = await buyer.ask(intent, params, question);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  const evidence = {
    minerId: a?.telegraph.minerId ?? null, receipt: a?.telegraph.receipt?.hash ?? null, signal: a?.telegraph.signal ?? null,
    costUsd: a?.telegraph.costUsd ?? null, error: a && a.ok ? null : (a?.error ?? error ?? 'no answer').slice(0, 200),
  };
  return { f: { fields: a && a.ok ? a.answer : null, at: Date.now(), jobId, evidence }, a };
}

/**
 * One period of one subscription: buy what is due, compare with the
 * subscriber's last delivery, investigate what needs action, and build the
 * deliverable. Updates `state` in place; the caller saves it once delivered.
 */
export async function fulfil(buyer: Buyer, state: DeskState, client: string, jobId: string, req: MonitorRequest): Promise<MonitorDeliverable> {
  let cost = zeroCost();
  const snaps: Snapshot[] = [];
  const evidence: MonitorDeliverable['evidence'] = [];
  for (const w of req.watch) {
    const key = subjectKey(w);
    const due = plan(state, w, Date.now());
    const subj = (state.subjects[key] ??= {});
    for (const fact of ['sanctions', 'registry'] as const) {
      if (due[fact]) {
        const { f, a } = await buyFact(buyer, w, fact, jobId);
        // A failed purchase never replaces an answer the desk already has
        if (f.fields !== null || !subj[fact]) subj[fact] = f;
        if (a) cost = addCost(cost, { telegraphUsd: a.telegraph.costUsd ?? 0, telegraphAnswers: 1 });
      }
      const f = subj[fact];
      if (f) evidence.push({ company: w.company, fact, boughtByThisJob: f.jobId === jobId, ...f.evidence });
    }
    snaps.push(snapshotFrom(w, { sanctions: subj.sanctions?.fields ?? null, registry: subj.registry?.fields ?? null, filings: null, news: null },
      { ...(subj.sanctions ? { sanctions: subj.sanctions.evidence } : {}), ...(subj.registry ? { registry: subj.registry.evidence } : {}) }));
  }

  const skey = subscriptionKey(client, req.subscriptionId);
  const before = state.subscriptions[skey];
  const found = events(snaps, before ? before.snapshots : null);
  const changes: MaterialChange[] = [];
  for (const s of snaps) {
    const es = found.filter((e) => e.company === s.company);
    const act = es.filter((e) => e.investigate);
    let inv: MaterialChange['investigation'] = null;
    if (act.length) {
      const subj = state.subjects[subjectKey(s)]!;
      const prior = subj.investigation;
      if (prior && Date.now() - prior.at < MONITOR_POLICY.investigationReuseMs && act.every((e) => prior.kinds.includes(e.kind))) {
        inv = { memoId: prior.memoId, url: prior.url, recommendation: prior.recommendation, reused: true };
      } else {
        try {
          const w = await buyer.investigate(briefFor(act, s), { entity: s.company, jurisdiction: s.jurisdiction, purpose: `ACP counterparty monitoring, subscription ${req.subscriptionId}, period ${req.period}` });
          const llm = w.memo.llm;
          cost = addCost(cost, {
            telegraphUsd: w.memo.cost.telegraphUsd, telegraphAnswers: w.memo.cost.paidRequests,
            modelTokens: llm?.totalTokens ?? w.memo.cost.llmTokens ?? 0,
            modelUsd: llm ? modelCost(llm.model, llm.promptTokens, llm.completionTokens) : 0,
            model: llm?.model ?? null,
          });
          subj.investigation = { memoId: w.id, url: buyer.memoUrl(w.id), recommendation: w.memo.recommendation, at: Date.now(), kinds: act.map((e) => e.kind) };
          inv = { memoId: w.id, url: buyer.memoUrl(w.id), recommendation: w.memo.recommendation, reused: false };
        } catch (err) {
          inv = null;
          act[0]!.text += ` (The investigation could not be run: ${(err instanceof Error ? err.message : String(err)).slice(0, 160)}.)`;
        }
      }
    }
    for (const e of es) changes.push({ ...e, investigation: e.investigate ? inv : null });
  }

  state.subscriptions[skey] = { client, lastPeriod: req.period, snapshots: snaps, deliveredAt: Date.now() };
  const changed = new Set(changes.map((c) => c.company));
  return {
    product: MONITOR_OFFERING,
    subscriptionId: req.subscriptionId,
    period: req.period,
    baseline: !before,
    comparedWithPeriod: before?.lastPeriod ?? null,
    materialChanges: changes,
    noChange: snaps.map((s) => s.company).filter((c) => !changed.has(c)),
    status: snaps.map((s) => {
      const subj = state.subjects[subjectKey(s)];
      return { company: s.company, sanctioned: s.sanctioned, registryActive: s.registryActive, legalName: s.legalName, sanctionsCheckedAt: iso(subj?.sanctions?.at), registryCheckedAt: iso(subj?.registry?.at) };
    }),
    evidence,
    cost,
    note: before
      ? `Compared with what this subscription was told in period ${before.lastPeriod}; only material changes are listed. Facts come from Telegraph's ranked miners, each with its escrow receipt and node signal.`
      : 'First period of this subscription: the state found is the baseline, so only what already needs action is listed. Later periods list only what changed.',
  };
}
