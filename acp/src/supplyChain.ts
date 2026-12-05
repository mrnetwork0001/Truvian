/**
 * An intelligence supply chain on ACP (Virtuals use case #55, "Autonomous
 * Commercial Intelligence Supply Chains").
 *
 * A customer asks for a full counterparty investigation: the company, where it
 * is registered, and optionally its web domain and a wallet it will pay from.
 * Truvian, the orchestrator:
 *
 *   1. plans the sub-tasks the requirement needs (fixed rules, below);
 *   2. finds specialists run by other builders on the Virtuals ACP registry
 *      (discover.ts), keeps only fixed fees within the per-job cap, prefers a
 *      record of completed jobs, and quotes the customer its own fee plus the
 *      specialists' prices;
 *   3. once funded, buys its own facts from Telegraph's ranked miners (the
 *      due diligence desk: sanctions screening and registry record, the
 *      wallet's balance read from the chain) and hires the specialists on ACP,
 *      naming itself the evaluator of their jobs;
 *   4. checks each specialist's delivery before paying: every consequential
 *      finding (a sanctions statement, a contract-or-wallet statement, a
 *      balance) against a fresh Telegraph answer or a chain read, through the
 *      same verifier that judges other agents' work (POST /api/verify-work).
 *      A contradicted delivery is rejected and the escrow goes back; an
 *      unverifiable one is paid but marked unverified, never used to decide;
 *   5. fills the gaps a specialist left (no quote, no delivery, rejected) with
 *      Telegraph answers and chain reads;
 *   6. combines everything into one deliverable with a recommendation under
 *      fixed rules, every part labelled with its source and cost, and books
 *      the job's revenue, specialist spend, Telegraph and model cost, margin.
 *
 * Payment for specialists: when the customer's job is a fund-transfer job,
 * the specialists' prices are forwarded to Truvian at funding (an ACP
 * pass-through) and whatever was not spent goes back at submission. Otherwise
 * Truvian fronts them from its wallet and charges them in the job's budget.
 */
import { AssetToken, FUND_TRANSFER_HOOK_ADDRESSES, type AcpAgent, type JobRoomEntry, type JobSession } from '@virtuals-protocol/acp-node-v2';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createPublicClient, formatEther, http } from 'viem';
import { base, mainnet } from 'viem/chains';
import { log } from './agent.js';
import { chain } from './config.js';
import { usdcBalance } from './balances.js';
import { addCost, modelCost, zeroCost, type CostLine } from './books.js';
import { Customer, type Judgement, type OrderResult } from './customer.js';
import { discover, roster, type Candidate } from './discover.js';
import { requirementOf } from './requirement.js';
import { diligence, intelligence, memoUrl, verifyWork, type DiligenceMemo, type StoredWork, type VerifiedWork } from './shield.js';

export const INVESTIGATION_OFFERING = process.env.ACP_INVESTIGATION_OFFERING?.trim() || 'counterpartyInvestigation';

export const SUPPLY_POLICY = {
  /** Truvian's own fee for orchestrating, verifying and writing the investigation */
  feeUsd: Number(process.env.ACP_INVESTIGATION_FEE_USD ?? '0.05'),
  /** Most Truvian pays one specialist job */
  perJobCapUsd: Number(process.env.ACP_SUBCONTRACT_CAP_USD ?? '0.25'),
  /** Most Truvian pays specialists across all jobs (a running total kept per wallet) */
  totalCapUsd: Number(process.env.ACP_SUBCONTRACT_TOTAL_CAP_USD ?? '1.00'),
  /** How long a specialist has to quote before the next candidate is tried */
  quoteTimeoutMs: Number(process.env.ACP_SUBCONTRACT_QUOTE_MINUTES ?? '4') * 60_000,
} as const;

export interface InvestigationRequest {
  entity: string;
  jurisdiction: string;
  domain?: string;
  wallets?: Array<{ chain: 'base' | 'ethereum'; address: string; token?: string }>;
}

const DOMAIN = /^(?=.{3,120}$)([a-z0-9-]+\.)+[a-z]{2,}$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function investigationRequestOf(req: Record<string, unknown> | null): InvestigationRequest | string {
  if (!req) return 'no requirement was sent';
  const entity = typeof req.entity === 'string' ? req.entity.trim() : '';
  const jurisdiction = typeof req.jurisdiction === 'string' ? req.jurisdiction.trim() : '';
  if (entity.length < 2 || entity.length > 160) return 'the requirement must name the counterparty: "entity"';
  if (jurisdiction.length < 2 || jurisdiction.length > 60) return 'the requirement must say where it is registered: "jurisdiction"';
  const out: InvestigationRequest = { entity, jurisdiction };
  if (req.domain !== undefined) {
    const d = String(req.domain).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!DOMAIN.test(d)) return 'domain must be a bare web domain such as example.com';
    out.domain = d;
  }
  if (Array.isArray(req.wallets)) {
    const ws: NonNullable<InvestigationRequest['wallets']> = [];
    for (const w of req.wallets.slice(0, 1) as Array<Record<string, unknown>>) {
      const chain = String(w?.chain ?? '').toLowerCase();
      if (chain !== 'base' && chain !== 'ethereum') return 'a wallet\'s chain must be base or ethereum';
      if (!ADDRESS.test(String(w.address ?? ''))) return 'a wallet\'s address must be a 0x address';
      ws.push({ chain, address: String(w.address), ...(typeof w.token === 'string' && ADDRESS.test(w.token) ? { token: w.token } : {}) });
    }
    if (ws.length) out.wallets = ws;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Planning: which specialists the requirement needs
// ---------------------------------------------------------------------------

export type Skill = 'corporate-footprint' | 'sanctions-address' | 'address-risk';
export interface Subtask { skill: Skill; why: string; input: Record<string, string> }

/** The sub-tasks a requirement needs from specialists. Truvian's own Telegraph diligence covers the company's sanctions and registry status. Pure. */
export function planSubtasks(r: InvestigationRequest): Subtask[] {
  const out: Subtask[] = [];
  if (r.domain) out.push({ skill: 'corporate-footprint', why: 'open-source corporate intelligence on the company\'s web presence', input: { entity: r.entity, domain: r.domain } });
  const w = r.wallets?.[0];
  if (w) {
    out.push({ skill: 'sanctions-address', why: 'screen the wallet the counterparty will pay from against sanctions address lists', input: { chain: w.chain, address: w.address } });
    out.push({ skill: 'address-risk', why: 'security risk of the counterparty\'s wallet before funds move', input: { chain: w.chain, address: w.address } });
  }
  return out;
}

/** Which registry offerings can do a sub-task, and the requirement each takes (from their published schemas, 4 Dec 2026). */
export const FIT: Record<Skill, { keywords: string[]; offerings: Record<string, (i: Record<string, string>) => Record<string, unknown>> }> = {
  'corporate-footprint': {
    keywords: ['company research', 'corporate intelligence', 'web search', 'footprint'],
    offerings: {
      company_full_profile: (i) => ({ domain: i.domain }),
      footprint_check: (i) => ({ domain: i.domain }),
      web_search: (i) => ({ query: `"${i.entity}" ${i.domain}`.slice(0, 200), category: 'general', max_results: 5 }),
    },
  },
  'sanctions-address': {
    keywords: ['sanctions screening', 'ofac', 'wallet verification', 'wallet risk'],
    offerings: {
      ofac_sanctions_screen: (i) => ({ address: i.address }),
      wallet_verification: (i) => ({ wallet_address: i.address }),
    },
  },
  'address-risk': {
    keywords: ['address risk', 'wallet risk', 'wallet verification', 'wallet recon', 'wallet security'],
    offerings: {
      address_risk_check: (i) => ({ chain: i.chain, address: i.address }),
      wallet_verification: (i) => ({ wallet_address: i.address }),
      wallet_recon: (i) => ({ address: i.address, chainId: i.chain === 'ethereum' ? 1 : 8453 }),
      ...(process.env.ACP_ALLOW_BASE_ONLY === '1' ? { wallet_security_healthcheck: (i: Record<string, string>) => ({ wallet_address: i.address }) } : {}),
    },
  },
};

/**
 * Specialists that took a job and never quoted are skipped for a day: a
 * reliable supply chain does not keep waiting on the same silent agent
 * (5 Dec 2026: an OFAC screening agent left job 83163 unanswered for 4 min).
 */
export function silentAgents(file: string, now = Date.now()): Set<string> {
  try {
    const j = JSON.parse(readFileSync(file, 'utf8')) as Record<string, number>;
    return new Set(Object.entries(j).filter(([, t]) => now - t < 86_400_000).map(([a]) => a));
  } catch {
    return new Set();
  }
}

export function markSilent(file: string, wallet: string): void {
  let j: Record<string, number> = {};
  try { j = JSON.parse(readFileSync(file, 'utf8')) as Record<string, number>; } catch { /* first */ }
  j[wallet.toLowerCase()] = Date.now();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(j, null, 1));
}

const successOf = (c: Candidate) => (typeof c.stats.successRate === 'number' ? c.stats.successRate : 0);

/**
 * The requirement for one offering, filled from its own published schema:
 * two agents can sell an offering of the same name with different fields
 * (a "web_search" asking for "q" where another asks for "query", 5 Dec 2026).
 * Null when a required field cannot be filled. Pure.
 */
export function buildRequirement(skill: Skill, schemaRaw: unknown, input: Record<string, string>): Record<string, unknown> | null {
  let schema: { properties?: Record<string, { enum?: unknown[]; type?: string }>; required?: string[] } | null = null;
  try { schema = typeof schemaRaw === 'string' ? JSON.parse(schemaRaw) : (schemaRaw as typeof schema); } catch { schema = null; }
  const props = schema?.properties;
  if (!props || !Object.keys(props).length) return FIT[skill].offerings[Object.keys(FIT[skill].offerings)[0]!]!(input);
  const query = skill === 'corporate-footprint' ? `"${input.entity}" ${input.domain}`.slice(0, 200) : input.address ?? '';
  const out: Record<string, unknown> = {};
  for (const [k, p] of Object.entries(props)) {
    const key = k.toLowerCase();
    let v: unknown;
    if (['q', 'query', 'search', 'keywords', 'question', 'prompt', 'topic'].includes(key)) v = query;
    else if (['domain', 'website', 'company_domain'].includes(key)) v = input.domain;
    else if (['url', 'site', 'target_url'].includes(key)) v = input.domain ? `https://${input.domain}` : undefined;
    else if (['address', 'wallet_address', 'wallet', 'walletaddress', 'target', 'account'].includes(key)) v = input.address;
    else if (['chain', 'network', 'blockchain'].includes(key)) v = input.chain;
    else if (['chainid', 'chain_id'].includes(key)) v = input.chain === 'ethereum' ? 1 : input.chain === 'base' ? 8453 : undefined;
    else if (['company', 'company_name', 'entity', 'name'].includes(key)) v = input.entity;
    if (v === undefined || v === '') continue;
    if (Array.isArray(p.enum) && !p.enum.includes(v)) continue;
    out[k] = v;
  }
  for (const r of schema?.required ?? []) if (!(r in out)) return null;
  return Object.keys(out).length ? out : null;
}

/** Rank the candidates for a sub-task: fit, within the cap; connected now first, then a record of completed jobs, then the cheaper. Pure. */
export function rankFor(skill: Skill, cands: Candidate[], capUsd: number): Candidate[] {
  const fit = FIT[skill].offerings;
  return cands
    .filter((c) => c.offering.name in fit && c.offering.priceUsd > 0 && c.offering.priceUsd <= capUsd && c.eligible)
    .sort((a, b) => Number(isOnline(b)) - Number(isOnline(a)) || successOf(b) - successOf(a) || a.offering.priceUsd - b.offering.priceUsd);
}

/**
 * Whether the agent is connected to ACP now: the registry reports a connected
 * agent's last activity as 2999-12-31. On 5 Dec 2026 three specialists that
 * were not connected (last active in July, or two days before) never quoted.
 */
export const isOnline = (c: Candidate) => (c.agent.lastActiveAt ?? '').startsWith('2999');

export interface Hire { subtasks: Subtask[]; candidate: Candidate; alternates: Candidate[]; requirement: Record<string, unknown> }

/**
 * One hire per sub-task, but one job when the best specialist for two
 * sub-tasks is the same offering (a wallet verification covers both the
 * sanctions screen and the risk check). Pure.
 */
export function chooseHires(subtasks: Subtask[], cands: Candidate[], capUsd: number, budgetUsd = Number.POSITIVE_INFINITY): Hire[] {
  const hires: Hire[] = [];
  let left = budgetUsd;
  for (const t of subtasks) {
    const ranked = rankFor(t.skill, cands, capUsd).filter((c) => c.offering.priceUsd <= left + 1e-9 || hires.some((h) => h.candidate === c));
    const best = ranked[0];
    if (!best) continue;
    // The specialist already hired for another sub-task covers this one at no extra cost
    const same = hires.find((h) => h.candidate.agent.walletAddress === best.agent.walletAddress && h.candidate.offering.name === best.offering.name);
    if (same) { same.subtasks.push(t); continue; }
    hires.push({ subtasks: [t], candidate: best, alternates: ranked.filter((c) => c.offering.priceUsd <= left + 1e-9).slice(1, 3), requirement: buildRequirement(t.skill, best.raw?.requirements, t.input) ?? {} });
    left -= best.offering.priceUsd;
  }
  return hires;
}

// ---------------------------------------------------------------------------
// Checking a specialist's delivery
// ---------------------------------------------------------------------------

export type CheckStatus = 'consistent' | 'contradicted' | 'unverifiable';
export interface Check { what: string; status: CheckStatus; detail: string; source: string }

/** Parse a delivery into an object when it is JSON (or JSON inside text), and keep its text. */
export function readDelivery(d: unknown): { obj: Record<string, unknown> | null; text: string } {
  if (d && typeof d === 'object') return { obj: d as Record<string, unknown>, text: JSON.stringify(d) };
  const text = String(d ?? '');
  try {
    const v = JSON.parse(text) as unknown;
    if (v && typeof v === 'object') return { obj: v as Record<string, unknown>, text };
  } catch { /* prose */ }
  const m = text.match(/\{[\s\S]*\}/);
  if (m) try { return { obj: JSON.parse(m[0]) as Record<string, unknown>, text }; } catch { /* not JSON */ }
  return { obj: null, text };
}

/** The first value under any of these keys, searched through nested objects. */
export function findKey(o: unknown, keys: string[], depth = 0): unknown {
  if (!o || typeof o !== 'object' || depth > 5) return undefined;
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) if (keys.includes(k.toLowerCase())) return v;
  for (const v of Object.values(o as Record<string, unknown>)) {
    const f = findKey(v, keys, depth + 1);
    if (f !== undefined) return f;
  }
  return undefined;
}

const asBool = (v: unknown): boolean | null => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : null);

/** What the specialist said about the address being sanctioned, if it said it in a structured field. */
export function sanctionsStatement(d: unknown): boolean | null {
  const { obj } = readDelivery(d);
  return asBool(findKey(obj, ['matched', 'sanctioned', 'is_sanctioned', 'issanctioned', 'onsanctionslist', 'ofac_match', 'sanctions_match']));
}

/** A specialist's OFAC address screen against Telegraph's sanctions screen of the same address (or entity). Pure. */
export function checkOfacScreen(d: unknown, telegraph: { listed: boolean; matches: string[] } | null): Check {
  const said = sanctionsStatement(d);
  if (said === null) return { what: 'sanctions statement', status: 'unverifiable', detail: 'the delivery has no structured sanctions result', source: 'none' };
  if (!telegraph) return { what: 'sanctions statement', status: 'unverifiable', detail: `said ${said ? 'listed' : 'not listed'}; Telegraph did not answer`, source: 'telegraph' };
  if (said === telegraph.listed) return { what: 'sanctions statement', status: 'consistent', detail: `both say ${said ? `listed${telegraph.matches[0] ? ` (${telegraph.matches[0]})` : ''}` : 'not listed'}`, source: 'telegraph' };
  return { what: 'sanctions statement', status: 'contradicted', detail: `the specialist said ${said ? 'listed' : 'not listed'}; Telegraph's sanctions screen says ${telegraph.listed ? `listed${telegraph.matches[0] ? ` (${telegraph.matches[0]})` : ''}` : 'not listed'}`, source: 'telegraph' };
}

/** A specialist's statement that the address is a contract or a wallet, against the chain. Pure. */
export function checkAddressRisk(d: unknown, chain: { isContract: boolean }): Check {
  const { obj, text } = readDelivery(d);
  let said = asBool(findKey(obj, ['iscontract', 'is_contract', 'contract']));
  if (said === null && /\b(EOA|externally[- ]owned)\b/i.test(text)) said = false;
  if (said === null) return { what: 'contract or wallet', status: 'unverifiable', detail: 'the delivery does not say whether the address is a contract', source: 'none' };
  if (said === chain.isContract) return { what: 'contract or wallet', status: 'consistent', detail: `both say ${said ? 'a contract' : 'a wallet (no code)'}`, source: 'chain' };
  return { what: 'contract or wallet', status: 'contradicted', detail: `the specialist said ${said ? 'a contract' : 'a wallet'}; the chain has ${chain.isContract ? 'code at the address' : 'no code at the address'}`, source: 'chain' };
}

/** Corporate intelligence about the right company: the delivery names the company or its domain. Pure. */
export function checkFootprint(d: unknown, r: { entity: string; domain: string }): Check {
  const { text } = readDelivery(d);
  const words = r.entity.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3 && !['inc', 'llc', 'ltd', 'global', 'group', 'holdings', 'company'].includes(w));
  const t = text.toLowerCase();
  const named = t.includes(r.domain.toLowerCase()) || words.some((w) => t.includes(w));
  if (text.trim().length < 40) return { what: 'about the company', status: 'contradicted', detail: 'the delivery is empty', source: 'delivery' };
  return named
    ? { what: 'about the company', status: 'consistent', detail: `the delivery names ${r.domain} or the company`, source: 'delivery' }
    : { what: 'about the company', status: 'contradicted', detail: `the delivery names neither ${r.domain} nor the company`, source: 'delivery' };
}

// ---------------------------------------------------------------------------
// The orchestrator
// ---------------------------------------------------------------------------

const RPC: Record<string, { chain: typeof base | typeof mainnet; url: string }> = {
  base: { chain: base, url: 'https://base-rpc.publicnode.com' },
  ethereum: { chain: mainnet, url: 'https://ethereum-rpc.publicnode.com' },
};

export async function readAddress(chainName: 'base' | 'ethereum', address: string): Promise<{ isContract: boolean; nativeBalance: string; nonce: number; block: string; source: string }> {
  const c = createPublicClient({ chain: RPC[chainName]!.chain, transport: http(RPC[chainName]!.url) });
  const a = address as `0x${string}`;
  const block = await c.getBlockNumber();
  const [code, bal, nonce] = await Promise.all([c.getCode({ address: a, blockNumber: block }), c.getBalance({ address: a, blockNumber: block }), c.getTransactionCount({ address: a, blockNumber: block })]);
  return { isContract: !!code && code !== '0x', nativeBalance: formatEther(bal), nonce, block: block.toString(), source: RPC[chainName]!.url };
}

export interface SpecialistResult {
  skill: string[];
  agent: { name: string; wallet: string; builder: 'another builder' | 'our own test agent' };
  offering: string;
  priceUsd: number;
  jobId: string | null;
  outcome: OrderResult['outcome'] | 'not-hired';
  paid: boolean;
  checks: Check[];
  verifyMemo: string | null;
  used: boolean;
  delivery: string | null;
  note: string;
}

export interface InvestigationDeliverable {
  product: string;
  subject: InvestigationRequest;
  recommendation: 'PROCEED' | 'REVIEW' | 'DECLINE';
  rule: string;
  truvian: { memoId: string; url: string; recommendation: string; summary: string; claims: unknown[]; telegraphAnswers: number };
  specialists: SpecialistResult[];
  gapsFilled: Array<{ gap: string; how: string; result: string; source: string }>;
  chain: Record<string, unknown> | null;
  cost: CostLine & { feeUsd: number; specialistBudgetUsd: number; returnedUsd: number };
  note: string;
}

interface Planned { req: InvestigationRequest; subtasks: Subtask[]; hires: Hire[]; budgetUsd: number; passThrough: boolean; candidates: number }

export interface OrchestratorHooks {
  onPlanned?(jobId: string, p: { hires: Array<{ agent: string; offering: string; priceUsd: number; skills: string[] }>; feeUsd: number; specialistBudgetUsd: number; passThrough: boolean; candidates: number }): void;
  onDelivered?(jobId: string, d: InvestigationDeliverable, hires: OrderResult[], t: { fundedAt: number; submittedAt: number }): void;
}

/**
 * Handle investigation jobs for an orchestrator agent. `hirer` is a Customer
 * on the same agent: it opens, funds and judges the specialists' jobs.
 */
export function orchestrator(agent: AcpAgent, opts: { role: string; wallet: string; hirer: Customer; hooks?: OrchestratorHooks; ownAgents?: Set<string>; silentFile?: string }) {
  const plans = new Map<string, Planned>();
  const done = new Set<string>();
  const once = (k: string) => (done.has(k) ? false : (done.add(k), true));
  const own = opts.ownAgents ?? new Set<string>();

  /** Plan a requirement: sub-tasks, specialists found on the registry, what they cost. Fronting the fees, only as far as the wallet holds. */
  async function planFor(req: InvestigationRequest, passThrough: boolean): Promise<Planned> {
    const subtasks = planSubtasks(req);
    const keywords: Record<string, string[]> = {};
    for (const t of subtasks) keywords[t.skill] = FIT[t.skill].keywords;
    const silent = opts.silentFile ? silentAgents(opts.silentFile) : new Set<string>();
    const live = subtasks.length ? await discover(agent, { capUsd: SUPPLY_POLICY.perJobCapUsd, skills: keywords, topK: 8 }) : [];
    const wanted = new Set(subtasks.flatMap((t) => Object.keys(FIT[t.skill].offerings)));
    const known = subtasks.length ? await roster(agent, { capUsd: SUPPLY_POLICY.perJobCapUsd, wanted, skill: (o) => subtasks.find((t) => o in FIT[t.skill].offerings)?.skill ?? null }) : [];
    const seen = new Set<string>();
    const cands = [...live, ...known].filter((c) => {
      const k = `${c.agent.walletAddress.toLowerCase()}:${c.offering.name}`;
      if (seen.has(k) || silent.has(c.agent.walletAddress.toLowerCase())) return false;
      seen.add(k);
      return true;
    });
    let room = Math.min(SUPPLY_POLICY.totalCapUsd, opts.hirer.headroom());
    if (!passThrough) room = Math.min(room, await usdcBalance(opts.wallet as `0x${string}`));
    const hires = chooseHires(subtasks, cands, SUPPLY_POLICY.perJobCapUsd, room);
    log(opts.role, `${cands.length} registry offering(s) considered; hiring ${hires.map((h) => `${h.candidate.agent.name}/${h.candidate.offering.name} $${h.candidate.offering.priceUsd}`).join(', ') || 'no one'} (room $${Number(room.toFixed(6))})`);
    return { req, subtasks, hires, budgetUsd: Number(hires.reduce((t, h) => t + h.candidate.offering.priceUsd, 0).toFixed(6)), passThrough, candidates: cands.length };
  }

  async function hireOne(h: Hire): Promise<{ r: OrderResult | null; c: Candidate; tried: string[] }> {
    const tried: string[] = [];
    for (const c of [h.candidate, ...h.alternates]) {
      if (own.has(c.agent.walletAddress.toLowerCase())) continue;
      const requirement = buildRequirement(h.subtasks[0]!.skill, c.raw?.requirements, h.subtasks[0]!.input);
      if (!requirement) { tried.push(`${c.agent.name}/${c.offering.name} (schema not fillable)`); continue; }
      tried.push(`${c.agent.name}/${c.offering.name}`);
      let r: OrderResult;
      try {
        r = await opts.hirer.order(c.raw, c.agent.walletAddress, requirement, {
          maxUsd: c.offering.priceUsd, quoteTimeoutMs: SUPPLY_POLICY.quoteTimeoutMs, timeoutMs: (c.offering.slaMinutes + 10) * 60_000,
          evaluate: null, // judged below, with the checks, before anything is paid
        });
      } catch (err) {
        log(opts.role, `hire ${c.agent.name}: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }
      if (r.outcome === 'timeout' && r.t.funded === null) { // never quoted: remember it, try the next
        if (opts.silentFile) markSilent(opts.silentFile, c.agent.walletAddress);
        continue;
      }
      return { r, c, tried };
    }
    return { r: null, c: h.candidate, tried };
  }

  /** Do the investigation: Truvian's diligence and the hires at once, check every delivery before paying, fill the gaps, decide. */
  async function run(p: Planned, label: string): Promise<{ d: InvestigationDeliverable; orders: OrderResult[] }> {
    const req = p.req;
    let cost = zeroCost();

    // Truvian's own facts, and the specialists, at the same time
    const w = req.wallets?.[0];
    const [dd, hired, chainRead] = await Promise.all([
      diligence({ entity: req.entity, jurisdiction: req.jurisdiction, ...(w?.token ? { wallets: [{ chain: w.chain, address: w.address, token: w.token }] } : {}), purpose: `investigation, ${label}` }).catch((err) => { log(opts.role, `diligence failed: ${err instanceof Error ? err.message : String(err)}`); return null; }),
      Promise.all(p.hires.map((h) => hireOne(h))),
      w ? readAddress(w.chain, w.address).catch(() => null) : Promise.resolve(null),
    ]);
    if (dd) cost = addCost(cost, { telegraphUsd: dd.memo.cost.telegraphUsd, telegraphAnswers: dd.memo.cost.paidRequests });
    const ddClaims = (dd?.memo.report.claims ?? []) as Array<Record<string, unknown>>;
    const entityListed = ddClaims.find((c) => c.kind === 'sanctions');

    // Check each delivery, then pay or reject
    const specialists: SpecialistResult[] = [];
    const orders: OrderResult[] = [];
    const gaps: InvestigationDeliverable['gapsFilled'] = [];
    const fillGaps = async (skills: string[]) => {
      for (const sk of skills) {
        if ((sk === 'sanctions-address' || sk === 'address-risk') && w) {
          if (sk === 'sanctions-address') {
            const a = await intelligence({ intent: 'SANCTIONS_SCREENING_MATCH_GENERAL', params: { name: w.address }, question: `Is the address ${w.address} on a sanctions list?` }).catch(() => null);
            if (a) cost = addCost(cost, { telegraphUsd: a.telegraph.costUsd ?? 0, telegraphAnswers: 1 });
            gaps.push({ gap: 'sanctions screen of the wallet', how: 'Telegraph SANCTIONS_SCREENING_MATCH_GENERAL on the address', result: a?.ok ? `matched: ${String(a.answer?.matched)}` : `no answer (${a?.error ?? 'error'})`, source: a?.telegraph.signal ?? 'none' });
          } else if (chainRead) {
            gaps.push({ gap: 'address risk', how: `chain read on ${w.chain} at block ${chainRead.block}`, result: `${chainRead.isContract ? 'contract' : 'wallet (no code)'}, ${chainRead.nonce} transactions sent, ${chainRead.nativeBalance} ETH`, source: chainRead.source });
          }
        }
        if (sk === 'corporate-footprint' && req.domain) {
          const a = await intelligence({ intent: 'NEWS_SEARCH_GENERAL', params: { query: `${req.entity} ${req.domain}` }, question: `Recent news about ${req.entity}` }).catch(() => null);
          if (a) cost = addCost(cost, { telegraphUsd: a.telegraph.costUsd ?? 0, telegraphAnswers: 1 });
          gaps.push({ gap: 'corporate footprint', how: 'Telegraph NEWS_SEARCH_GENERAL', result: a?.ok ? JSON.stringify(a.answer).slice(0, 300) : `no answer (${a?.error ?? 'error'})`, source: a?.telegraph.signal ?? 'none' });
        }
      }
    };
    const hiredSkills = new Set(p.hires.flatMap((h) => h.subtasks.map((t) => t.skill)));
    for (let i = 0; i < p.hires.length; i++) {
      const h = p.hires[i]!;
      const { r, c, tried } = hired[i]!;
      const skills = h.subtasks.map((t) => t.skill);
      const result: SpecialistResult = { skill: skills, agent: { name: c.agent.name, wallet: c.agent.walletAddress, builder: own.has(c.agent.walletAddress.toLowerCase()) ? 'our own test agent' : 'another builder' }, offering: c.offering.name, priceUsd: c.offering.priceUsd, jobId: r?.jobId ?? null, outcome: r?.outcome ?? 'not-hired', paid: false, checks: [], verifyMemo: null, used: false, delivery: null, note: tried.length ? `tried ${tried.join(', ')}` : 'no specialist reachable' };
      if (r) orders.push(r);
      if (r && r.t.submitted !== null && r.deliverable !== null) {
        result.delivery = readDelivery(r.deliverable).text.slice(0, 1500);
        // Consequential findings: sanctions (Telegraph), contract-or-wallet (chain), and anything else the verifier can read from the text
        if (skills.includes('sanctions-address') && w) {
          const said = sanctionsStatement(r.deliverable);
          let v: VerifiedWork | null = null;
          if (said !== null) {
            v = (await verifyWork({ task: `${c.agent.name} screened ${w.address} against sanctions lists for ACP job ${r.jobId}`, requirements: [], deliverable: { claims: [{ kind: 'sanctions', entity: w.address, listed: said }] }, worker: `acp:${c.agent.walletAddress}` }).catch(() => null)) as VerifiedWork | null;
          }
          if (v) {
            result.verifyMemo = v.id;
            cost = addCost(cost, { telegraphUsd: v.memo.cost.telegraphUsd, telegraphAnswers: v.memo.cost.paidRequests });
            const chk = v.memo.checks[0];
            result.checks.push({ what: 'sanctions statement', status: chk?.status === 'confirmed' ? 'consistent' : chk?.status === 'contradicted' ? 'contradicted' : 'unverifiable', detail: `${chk?.title ?? v.memo.verdict}: ${chk?.detail ?? v.memo.verdictRule}`.slice(0, 300), source: `Telegraph, verifier memo ${v.id}` });
          } else {
            result.checks.push(checkOfacScreen(r.deliverable, null));
          }
        }
        if (skills.includes('address-risk') && chainRead) result.checks.push(checkAddressRisk(r.deliverable, chainRead));
        if (skills.includes('corporate-footprint') && req.domain) result.checks.push(checkFootprint(r.deliverable, { entity: req.entity, domain: req.domain }));
        const contradicted = result.checks.filter((k) => k.status === 'contradicted');
        const j: Judgement = contradicted.length
          ? { accept: false, reason: `Rejected by Truvian: ${contradicted.map((k) => `${k.what}: ${k.detail}`).join('; ')}`.slice(0, 600) }
          : { accept: true, reason: `Accepted by Truvian: ${result.checks.map((k) => `${k.what} ${k.status}`).join('; ') || 'delivered'}.`.slice(0, 600) };
        const s = agent.getSession(chain().id, r.jobId);
        if (s && s.status === 'submitted') {
          if (j.accept) await s.complete(j.reason); else await s.reject(j.reason);
          r.judgement = j;
          r.outcome = j.accept ? 'completed' : 'rejected';
        }
        result.outcome = r.outcome;
        result.paid = j.accept;
        result.used = j.accept && result.checks.some((k) => k.status === 'consistent');
        if (result.paid) cost = addCost(cost, { subcontractUsd: r.budgetUsd ?? c.offering.priceUsd });
        log(opts.role, `${label}: ${c.agent.name} job ${r.jobId} ${j.accept ? 'accepted and paid' : 'rejected'}: ${j.reason.slice(0, 140)}`);
      }
      // A gap: fill it from Telegraph and the chain
      if (!result.paid) await fillGaps(skills);
      specialists.push(result);
    }

    // Sub-tasks no affordable specialist could take: Telegraph and the chain
    await fillGaps(p.subtasks.map((t) => t.skill).filter((sk) => !hiredSkills.has(sk)));

    // The recommendation, under fixed rules
    const ddRec = dd?.memo.recommendation ?? 'REVIEW';
    const hit = specialists.some((s) => s.used && s.checks.some((k) => k.what === 'sanctions statement' && k.status === 'consistent' && sanctionsStatement(s.delivery) === true));
    let recommendation: InvestigationDeliverable['recommendation'] = ddRec;
    let rule = dd ? `Truvian's Telegraph diligence: ${dd.memo.recommendationRule}` : 'Truvian\'s diligence did not complete, so a person must review';
    if (hit) { recommendation = 'DECLINE'; rule = 'a specialist\'s sanctions hit on the wallet was confirmed by Telegraph'; }
    else if (recommendation === 'PROCEED' && specialists.some((s) => !s.paid && s.outcome !== 'not-hired')) { recommendation = 'REVIEW'; rule = 'a specialist\'s finding was contradicted or missing; the gap was filled from Telegraph, but a person should look'; }

    const passKeep = p.passThrough ? cost.subcontractUsd : 0;
    const returned = p.passThrough ? Number((p.budgetUsd - passKeep).toFixed(6)) : 0;
    const d: InvestigationDeliverable = {
      product: INVESTIGATION_OFFERING,
      subject: req,
      recommendation, rule,
      truvian: dd ? { memoId: dd.id, url: memoUrl(dd.id), recommendation: dd.memo.recommendation, summary: dd.memo.report.summary, claims: dd.memo.report.claims, telegraphAnswers: dd.memo.cost.paidRequests } : { memoId: '', url: '', recommendation: 'REVIEW', summary: 'diligence failed', claims: [], telegraphAnswers: 0 },
      specialists, gapsFilled: gaps,
      chain: chainRead ? { chain: w!.chain, address: w!.address, ...chainRead } : null,
      cost: { ...cost, feeUsd: SUPPLY_POLICY.feeUsd, specialistBudgetUsd: p.budgetUsd, returnedUsd: returned },
      note: `Specialists were found on the Virtuals ACP registry and hired on ACP by Truvian; each delivery was checked against Telegraph or the chain before it was paid. Entity sanctions status from Telegraph: ${entityListed ? (entityListed.listed ? 'listed' : 'not listed') : 'not answered'}.`,
    };
    return { d, orders };
  }

  const handle = async function handle(session: JobSession, entry: JobRoomEntry): Promise<boolean> {
    if (!session.roles.includes('provider')) return false;
    // The job room can arrive before the job's description is indexed: look again, and accept a requirement that names the service
    let job = session.job ?? (await session.fetchJob().catch(() => null));
    if (job && job.description !== INVESTIGATION_OFFERING && !job.description) job = await session.fetchJob().catch(() => job);
    if (job?.description !== INVESTIGATION_OFFERING && requirementOf(session)?.service !== INVESTIGATION_OFFERING) return false;
    const parsed = investigationRequestOf(requirementOf(session));
    if (entry.kind === 'message' && entry.contentType === 'requirement' && session.status === 'open' && once(`${session.jobId}:budget`)) {
      if (typeof parsed === 'string') { await session.sendMessage(`Truvian cannot take this job: ${parsed}.`); return true; }
      const hook = (FUND_TRANSFER_HOOK_ADDRESSES[session.chainId] ?? '').toLowerCase();
      const p = await planFor(parsed, !!hook && (job?.hookAddress ?? '').toLowerCase() === hook);
      plans.set(session.jobId, p);
      const fee = SUPPLY_POLICY.feeUsd;
      opts.hooks?.onPlanned?.(session.jobId, { hires: p.hires.map((h) => ({ agent: h.candidate.agent.name, offering: h.candidate.offering.name, priceUsd: h.candidate.offering.priceUsd, skills: h.subtasks.map((t) => t.skill) })), feeUsd: fee, specialistBudgetUsd: p.budgetUsd, passThrough: p.passThrough, candidates: p.candidates });
      log(opts.role, `job ${session.jobId}: ${p.candidates} registry offering(s) considered; hiring ${p.hires.map((h) => `${h.candidate.agent.name}/${h.candidate.offering.name} $${h.candidate.offering.priceUsd}`).join(', ') || 'no one'}; quoting $${fee} fee + $${p.budgetUsd} for specialists${p.passThrough ? ' (forwarded at funding)' : ''}`);
      if (p.passThrough && p.budgetUsd > 0) await session.setBudgetWithFundRequest(AssetToken.usdc(fee, session.chainId), AssetToken.usdc(p.budgetUsd, session.chainId), opts.wallet);
      else await session.setBudget(AssetToken.usdc(Number((fee + p.budgetUsd).toFixed(6)), session.chainId));
      return true;
    }
    if (entry.kind !== 'system' || entry.event.type !== 'job.funded' || session.status !== 'funded' || !once(`${session.jobId}:work`)) return true;
    const p = plans.get(session.jobId);
    if (!p || typeof parsed === 'string') return true;
    const fundedAt = Date.now();
    log(opts.role, `job ${session.jobId}: funded; Truvian's diligence and ${p.hires.length} specialist hire(s) start`);
    const { d, orders } = await run(p, `ACP job ${session.jobId}`);
    const cost = d.cost, returned = d.cost.returnedUsd, recommendation = d.recommendation;
    const raw = JSON.stringify(d);
    if (returned > 0) await session.submit(raw, AssetToken.usdc(returned, session.chainId));
    else await session.submit(raw);
    log(opts.role, `job ${session.jobId}: delivered ${recommendation}; specialists paid $${cost.subcontractUsd}, Telegraph $${cost.telegraphUsd}${returned > 0 ? `, $${returned} returned` : ''}`);
    opts.hooks?.onDelivered?.(session.jobId, d, orders, { fundedAt, submittedAt: Date.now() });
    return true;
  };
  return Object.assign(handle, { plan: planFor, run });
}

export { modelCost };
export type { StoredWork, DiligenceMemo };
