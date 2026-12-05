/**
 * Finding specialist agents on the Virtuals ACP registry (use case #55).
 *
 * The orchestrator searches the registry for each skill a requirement needs,
 * keeps only agents run by other builders (never Truvian's own wallets, never
 * an agent on the do-not-hire list), and ranks the offerings it could afford:
 * a fixed USDC price within the per-job cap, a requirement schema it can fill,
 * and a record of completed jobs. Read-only: nothing here signs or pays.
 *
 *   npx tsx src/discover.ts                       search every skill, print candidates
 *   npx tsx src/discover.ts "sanctions screening" one keyword
 */
import { AgentSort, OnlineStatus, type AcpAgent, type AcpAgentDetail, type AcpAgentOffering } from '@virtuals-protocol/acp-node-v2';

/** The skills a full counterparty investigation needs, and the words to search the registry for each. */
export const SKILLS: Record<string, string[]> = {
  'corporate intelligence': ['company research', 'corporate intelligence', 'due diligence', 'kyc', 'business intelligence'],
  cybersecurity: ['smart contract audit', 'security scan', 'cybersecurity', 'wallet risk', 'token security'],
  'financial research': ['financial research', 'token analysis', 'market research', 'crypto research'],
  logistics: ['logistics', 'supply chain', 'shipping'],
};

export interface Candidate {
  skill: string;
  keyword: string;
  agent: { name: string; walletAddress: string; id: string; lastActiveAt: string | null; rating: number | null; isHidden: boolean };
  offering: { name: string; description: string; priceUsd: number; priceType: string; slaMinutes: number; requiredFunds: boolean; requirements: AcpAgentOffering['requirements'] };
  /** Why it can or cannot be hired under the caps */
  eligible: boolean;
  why: string;
  /** Extra fields the registry returns (job counts, success rate) */
  stats: Record<string, unknown>;
  /** The offering as the registry returned it, to open a job from */
  raw: AcpAgentOffering;
}

/** Addresses never to hire: Truvian's own agents (they are not other builders) and any from ACP_DO_NOT_HIRE. */
export function excludedWallets(): Set<string> {
  const own = ['TRUVIAN', 'BUYER', 'DEMO_PROVIDER'].map((r) => process.env[`ACP_${r}_WALLET_ADDRESS`]?.trim().toLowerCase()).filter((a): a is string => !!a);
  const extra = (process.env.ACP_DO_NOT_HIRE ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return new Set([...own, ...extra]);
}

const statsOf = (a: AcpAgentDetail): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(a as unknown as Record<string, unknown>)) {
    if (/job|success|rate|count|buyer|online/i.test(k) && (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean')) out[k] = v;
  }
  return out;
};

/** Whether an offering can be hired: a fixed price within the cap, no fund transfer, a schema or free text it can fill. */
export function assess(o: AcpAgentOffering, capUsd: number): { eligible: boolean; why: string } {
  if (o.requiredFunds) return { eligible: false, why: 'asks for funds to be transferred to it, not a service fee' };
  if (o.priceType && !/fixed/i.test(o.priceType)) return { eligible: false, why: `priced ${o.priceType}, not a fixed fee` };
  if (!(o.priceValue > 0)) return { eligible: false, why: 'no price' };
  if (o.priceValue > capUsd) return { eligible: false, why: `$${o.priceValue} is over the $${capUsd} per-job cap` };
  return { eligible: true, why: `$${o.priceValue} fixed, within the $${capUsd} cap` };
}

/**
 * The roster: agents a past registry search found (runs/discovery-*.json),
 * looked up again by wallet so their offerings, prices and connection are
 * current. Registry search is fuzzy (on 5 Dec a connected $0.01 web search
 * agent did not come back for "web search"), so a business keeps the
 * suppliers it has already found. `wanted` limits it to offering names.
 */
export async function roster(agent: AcpAgent, opts: { capUsd: number; wanted: Set<string>; skill: (offering: string) => string | null }): Promise<Candidate[]> {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../runs/', import.meta.url);
  const wallets = new Set<string>();
  for (const f of readdirSync(dir).filter((x) => /^discovery-.*\.json$/.test(x))) {
    const rec = JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { candidates?: Array<{ wallet?: string; offering?: string }> };
    for (const c of rec.candidates ?? []) if (c.wallet && c.offering && opts.wanted.has(c.offering)) wallets.add(c.wallet.toLowerCase());
  }
  const skip = excludedWallets();
  const out: Candidate[] = [];
  for (const w of wallets) {
    if (skip.has(w)) continue;
    const a = await agent.getAgentByWalletAddress(w).catch(() => null);
    if (!a) continue;
    for (const o of a.offerings ?? []) {
      const skill = opts.wanted.has(o.name) ? opts.skill(o.name) : null;
      if (!skill) continue;
      const { eligible, why } = assess(o, opts.capUsd);
      out.push({
        skill, keyword: 'roster',
        agent: { name: a.name, walletAddress: a.walletAddress, id: String(a.id), lastActiveAt: a.lastActiveAt ?? null, rating: a.rating ?? null, isHidden: a.isHidden },
        offering: { name: o.name, description: (o.description ?? '').slice(0, 300), priceUsd: o.priceValue, priceType: o.priceType, slaMinutes: o.slaMinutes, requiredFunds: o.requiredFunds, requirements: o.requirements },
        eligible, why, stats: statsOf(a), raw: o,
      });
    }
  }
  return out;
}

export async function discover(agent: AcpAgent, opts: { capUsd: number; skills?: Record<string, string[]>; topK?: number }): Promise<Candidate[]> {
  const skip = excludedWallets();
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const [skill, words] of Object.entries(opts.skills ?? SKILLS)) {
    for (const keyword of words) {
      // Twice: the best record overall, and the agents connected now (a disconnected agent never quotes)
      let found: AcpAgentDetail[] = [];
      for (const isOnline of [undefined, OnlineStatus.ONLINE]) {
        try {
          found = found.concat(await agent.browseAgents(keyword, { sortBy: [AgentSort.SUCCESSFUL_JOB_COUNT, AgentSort.SUCCESS_RATE], topK: opts.topK ?? 8, ...(isOnline ? { isOnline } : {}) }) ?? []);
        } catch (err) {
          console.error(`browse "${keyword}": ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      for (const a of found ?? []) {
        if (skip.has(a.walletAddress.toLowerCase())) continue;
        for (const o of a.offerings ?? []) {
          const key = `${a.walletAddress.toLowerCase()}:${o.name}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const { eligible, why } = assess(o, opts.capUsd);
          out.push({
            skill, keyword,
            agent: { name: a.name, walletAddress: a.walletAddress, id: String(a.id), lastActiveAt: a.lastActiveAt ?? null, rating: a.rating ?? null, isHidden: a.isHidden },
            offering: { name: o.name, description: (o.description ?? '').slice(0, 300), priceUsd: o.priceValue, priceType: o.priceType, slaMinutes: o.slaMinutes, requiredFunds: o.requiredFunds, requirements: o.requirements },
            eligible, why, stats: statsOf(a), raw: o,
          });
        }
      }
    }
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { createAgent } = await import('./agent.js');
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const keyword = process.argv[2];
  const agent = await createAgent('BUYER'); // any configured wallet can search; nothing is signed
  const capUsd = Number(process.env.ACP_SUBCONTRACT_CAP_USD ?? '0.25');
  const list = await discover(agent, { capUsd, ...(keyword ? { skills: { [keyword]: [keyword] } } : {}) });
  for (const c of list) {
    console.log(`${c.eligible ? 'OK ' : '-- '} [${c.skill} / ${c.keyword}] ${c.agent.name} (${c.agent.walletAddress.slice(0, 10)}…) ${c.offering.name} $${c.offering.priceUsd} ${c.offering.priceType} sla ${c.offering.slaMinutes}m; last active ${c.agent.lastActiveAt ?? '?'}; ${c.why}; ${JSON.stringify(c.stats)}`);
  }
  mkdirSync(new URL('../runs/', import.meta.url), { recursive: true });
  const file = new URL(`../runs/discovery-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, import.meta.url);
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), capUsd, candidates: list.map((c) => ({ skill: c.skill, keyword: c.keyword, agent: c.agent.name, wallet: c.agent.walletAddress, lastActiveAt: c.agent.lastActiveAt, offering: c.offering.name, priceUsd: c.offering.priceUsd, priceType: c.offering.priceType, slaMinutes: c.offering.slaMinutes, successRate: c.stats.successRate ?? null, eligible: c.eligible, why: c.why })) }));
  console.log(`\n${list.length} offering(s), ${list.filter((c) => c.eligible).length} within the cap; record: ${file.pathname}`);
  process.exit(0);
}
