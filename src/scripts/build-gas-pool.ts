/**
 * Builds evaluation-pool rows for GAS_PRICE_GENERAL: the transaction-fee level of a named EVM
 * network at a stated, pinned block, read from that block's header and from eth_feeHistory.
 *
 * Every figure comes from the block header (baseFeePerGas, gasUsed, gasLimit, timestamp, hash) and
 * from eth_feeHistory at the same block (the 50th-percentile reward, the block's median priority
 * fee). They are read from two public RPC endpoints run by different organisations, which must
 * agree exactly on the block hash, base fee, gas used, gas limit, timestamp and reward percentile.
 * A third endpoint run by a further organisation is then asked too: a case it contradicts is
 * dropped, and a check that does not answer is recorded in the manifest. A case whose block does
 * not come out the way its kind needs (a later block whose fee is the same, a priority fee of 0)
 * is dropped, never relabelled. The block is pinned, so the truth stays right for as long as the
 * chain exists. Avalanche C-Chain's public nodes serve eth_feeHistory only for the last few
 * thousand blocks, so its rows read the block header only (base fee, gas used, gas limit) and
 * say so; that keeps the batch rebuildable later.
 *
 * Cases, each with the mistake it invites as the worse answer:
 *   - unit:          the base fee in gwei; worse answer gives the wei figure labelled gwei,
 *   - tip_confusion: the median priority fee (tip) in gwei; worse answer gives the base fee,
 *   - later_block:   the base fee at the asked block; worse answer gives the base fee at a much
 *                    later block, as if it were the asked block's,
 *   - later_tip:     the median priority fee at the asked block; worse answer gives the median
 *                    priority fee at a much later block (BNB Smart Chain, where the base fee is 0,
 *                    and Polygon PoS),
 *   - l2_vs_l1:      the base fee of an Ethereum rollup (Base mainnet, Arbitrum One, OP Mainnet);
 *                    worse answer gives Ethereum mainnet's base fee at the same time. The Ethereum
 *                    block quoted is the one whose timestamp is truly nearest the rollup block's:
 *                    the first Ethereum block at or after the rollup timestamp is compared with its
 *                    predecessor, and the nearer of the two wins. On an exact tie the earlier block
 *                    is taken and the truth says so, giving the seconds on either side. A self-check
 *                    confirms the chosen block is at least as near the timestamp as both neighbours,
 *   - polygon_tip:   the typical total gas price on Polygon PoS (base fee plus median priority
 *                    fee); worse answer quotes the base fee alone, ignoring the high priority fee,
 *   - transfer_cost: the native-coin cost of a standard 21,000-gas transfer at the block's typical
 *                    fee (base fee plus median priority fee); worse answer slips a unit (the gwei
 *                    figure, or the wei figure, labelled as the coin). The cost is given in the
 *                    native coin, and the truth says so: no US-dollar figure is given, because the
 *                    two exchange candle sources it would need could not both be reached.
 *
 * Every asked block, comparison block and Ethereum comparison block must be a December 2026
 * reading; anything outside that month is dropped, never relabelled.
 *
 *   BATCH=gas-batch1 npx tsx src/scripts/build-gas-pool.ts > evaluator/pool-registry/gas-batch1.jsonl 2> evaluator/pool-registry/gas-batch1.manifest.local
 */
import { createHash } from 'node:crypto';
import { formatUnits } from 'viem';

const SALT = process.env.BATCH ?? 'gas-batch1';
const h = (s: string) => createHash('sha256').update(`${SALT}|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => h(key(a)).localeCompare(h(key(b))));

const UA = 'Truvian pool builder (https://github.com/mrnetwork0001/Truvian)';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ chains and providers

type ChainKey = 'ethereum' | 'base' | 'arbitrum' | 'optimism' | 'polygon' | 'bsc' | 'avalanche';
interface Provider { url: string; org: string }
interface ChainCfg {
  label: string;
  coin: string;
  explorer: string;
  /** First two are the truth pair (different organisations); the rest are checks. */
  providers: Provider[];
  /** Whether eth_feeHistory reward percentiles are read (false: block header only). */
  feeHistory: boolean;
}

const CHAINS: Record<ChainKey, ChainCfg> = {
  ethereum: {
    label: 'Ethereum mainnet', coin: 'ETH', explorer: 'https://etherscan.io/block', feeHistory: true,
    providers: [
      { url: 'https://eth-mainnet.public.blastapi.io', org: 'Blast API' },
      { url: 'https://1.rpc.thirdweb.com', org: 'thirdweb' },
      { url: 'https://eth-pokt.nodies.app', org: 'POKT Network' },
      { url: 'https://rpc.mevblocker.io', org: 'Flashbots' },
    ],
  },
  base: {
    label: 'Base mainnet', coin: 'ETH', explorer: 'https://basescan.org/block', feeHistory: true,
    providers: [
      { url: 'https://mainnet.base.org', org: 'Coinbase' },
      { url: 'https://base.drpc.org', org: 'dRPC' },
      { url: 'https://base-pokt.nodies.app', org: 'POKT Network' },
      { url: 'https://8453.rpc.thirdweb.com', org: 'thirdweb' },
    ],
  },
  arbitrum: {
    label: 'Arbitrum One', coin: 'ETH', explorer: 'https://arbiscan.io/block', feeHistory: true,
    providers: [
      { url: 'https://api.zan.top/arb-one', org: 'Zan' },
      { url: 'https://42161.rpc.thirdweb.com', org: 'thirdweb' },
      { url: 'https://arb-pokt.nodies.app', org: 'POKT Network' },
      { url: 'https://arbitrum-one.public.blastapi.io', org: 'Blast API' },
    ],
  },
  optimism: {
    label: 'OP Mainnet', coin: 'ETH', explorer: 'https://optimistic.etherscan.io/block', feeHistory: true,
    providers: [
      { url: 'https://mainnet.optimism.io', org: 'OP Labs' },
      { url: 'https://optimism.drpc.org', org: 'dRPC' },
      { url: 'https://op-pokt.nodies.app', org: 'POKT Network' },
      { url: 'https://10.rpc.thirdweb.com', org: 'thirdweb' },
    ],
  },
  polygon: {
    label: 'Polygon PoS', coin: 'POL', explorer: 'https://polygonscan.com/block', feeHistory: true,
    providers: [
      { url: 'https://polygon.drpc.org', org: 'dRPC' },
      { url: 'https://rpc-mainnet.matic.quiknode.pro', org: 'QuickNode' },
      { url: 'https://137.rpc.thirdweb.com', org: 'thirdweb' },
      { url: 'https://1rpc.io/matic', org: '1RPC' },
    ],
  },
  bsc: {
    label: 'BNB Smart Chain', coin: 'BNB', explorer: 'https://bscscan.com/block', feeHistory: true,
    providers: [
      { url: 'https://bsc-dataseed.binance.org', org: 'Binance' },
      { url: 'https://56.rpc.thirdweb.com', org: 'thirdweb' },
      { url: 'https://bsc-dataseed1.defibit.io', org: 'Defibit' },
      { url: 'https://bsc-dataseed1.ninicoin.io', org: 'Ninicoin' },
    ],
  },
  avalanche: {
    label: 'Avalanche C-Chain', coin: 'AVAX', explorer: 'https://snowtrace.io/block', feeHistory: false,
    providers: [
      { url: 'https://api.avax.network/ext/bc/C/rpc', org: 'Ava Labs' },
      { url: 'https://avalanche.drpc.org', org: 'dRPC' },
      { url: 'https://avalanche-c-chain-rpc.publicnode.com', org: 'PublicNode' },
      { url: 'https://43114.rpc.thirdweb.com', org: 'thirdweb' },
    ],
  },
};

// ------------------------------------------------------------------ reads

interface RpcOpts { attempts?: number; timeoutMs?: number }
const lastHit = new Map<string, number>();
/** Minimum gap between requests to one host, so public endpoints are not hammered. */
async function pace(url: string): Promise<void> {
  const host = new URL(url).host;
  const gap = host.endsWith('nodies.app') ? 900 : 250;
  const wait = (lastHit.get(host) ?? 0) + gap - Date.now();
  if (wait > 0) await sleep(wait);
  lastHit.set(host, Date.now());
}
async function rpc(url: string, method: string, params: unknown[], opts: RpcOpts = {}): Promise<any> {
  const attempts = opts.attempts ?? 5;
  const timeoutMs = opts.timeoutMs ?? 15_000;
  let last = '';
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      await pace(url);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      let j: any;
      try { j = JSON.parse(text); } catch { throw new Error(`HTTP ${res.status}: ${text.slice(0, 80)}`); }
      if (j.error) throw new Error(String(j.error.message ?? JSON.stringify(j.error)).slice(0, 140));
      if (j.result === undefined || j.result === null) throw new Error('null result');
      return j.result;
    } catch (e) {
      last = (e as Error).message;
      const rateLimited = /rate limit|too many|429/i.test(last);
      if (attempt + 1 < attempts) await sleep(rateLimited ? 2_500 * (attempt + 1) : 400 * (attempt + 1));
    }
  }
  throw new Error(`${new URL(url).host}: ${last}`);
}

interface BlockView { hash: string; ts: number; baseW: bigint; tipW: bigint | null; gasUsed: bigint; gasLimit: bigint }

async function readProvider(p: Provider, block: number, wantTip: boolean, opts: RpcOpts = {}): Promise<BlockView> {
  const hexBlock = `0x${block.toString(16)}`;
  const hdr = await rpc(p.url, 'eth_getBlockByNumber', [hexBlock, false], opts);
  if (!hdr || typeof hdr.hash !== 'string' || typeof hdr.baseFeePerGas !== 'string' || typeof hdr.timestamp !== 'string') {
    throw new Error(`${new URL(p.url).host}: no EIP-1559 block header for ${block}`);
  }
  const baseW = BigInt(hdr.baseFeePerGas), ts = Number(BigInt(hdr.timestamp));
  const gasUsed = BigInt(hdr.gasUsed), gasLimit = BigInt(hdr.gasLimit);
  let tipW: bigint | null = null;
  if (wantTip) {
    const fh = await rpc(p.url, 'eth_feeHistory', [1, hexBlock, [50]], opts);
    if (Number(BigInt(fh.oldestBlock)) !== block) throw new Error(`${new URL(p.url).host}: eth_feeHistory oldestBlock ${fh.oldestBlock} is not ${block}`);
    if (!Array.isArray(fh.baseFeePerGas) || BigInt(fh.baseFeePerGas[0]) !== baseW) throw new Error(`${new URL(p.url).host}: eth_feeHistory base fee differs from the block header`);
    if (!fh.reward?.[0]?.[0]) throw new Error(`${new URL(p.url).host}: eth_feeHistory returned no reward percentile`);
    tipW = BigInt(fh.reward[0][0]);
  }
  return { hash: hdr.hash.toLowerCase(), ts, baseW, tipW, gasUsed, gasLimit };
}

const sameView = (a: BlockView, b: BlockView) => a.hash === b.hash && a.ts === b.ts && a.baseW === b.baseW
  && a.tipW === b.tipW && a.gasUsed === b.gasUsed && a.gasLimit === b.gasLimit;

interface Agreed { view: BlockView; pair: [Provider, Provider]; check: { provider: Provider; same: boolean } | null }

async function agreed(chainKey: ChainKey, block: number, wantTip: boolean): Promise<Agreed> {
  const cfg = CHAINS[chainKey];
  const pair: [Provider, Provider] = [cfg.providers[0]!, cfg.providers[1]!];
  const [a, b] = await Promise.all([readProvider(pair[0], block, wantTip), readProvider(pair[1], block, wantTip)]);
  if (!sameView(a, b)) {
    throw new Error(`pair disagree at ${block}: ${pair[0].org} base ${a.baseW} tip ${a.tipW} vs ${pair[1].org} base ${b.baseW} tip ${b.tipW}`);
  }
  let check: { provider: Provider; same: boolean } | null = null;
  for (const p of cfg.providers.slice(2)) {
    try {
      // One quick attempt per check provider: a check that does not answer is not an error.
      const c = await readProvider(p, block, wantTip, { attempts: 1, timeoutMs: 12_000 });
      check = { provider: p, same: sameView(a, c) };
      break;
    } catch {
      // the next check provider
    }
  }
  return { view: a, pair, check };
}

interface NearestEth {
  block: number;
  ag: Agreed;
  /** Whether the floor and ceiling Ethereum blocks are equally near the target timestamp. */
  tie: boolean;
  /** Seconds from the floor block up to the target, and from the target up to the ceiling block. */
  beforeSec: number;
  afterSec: number;
  floorBlock: number;
  floorTs: number;
  ceilBlock: number;
  ceilTs: number;
}

/**
 * The Ethereum mainnet block whose timestamp is nearest to a timestamp: the first block at or
 * after the target is compared with its predecessor, and the nearer one wins. On an exact tie the
 * earlier block is chosen, and the tie is reported so the truth can word it honestly. A self-check
 * then confirms the chosen block is at least as near the target as both of its own neighbours.
 */
async function nearestEthereum(targetTs: number, latest: { n: number; ts: number }): Promise<NearestEth> {
  const probe = CHAINS.ethereum.providers[0]!;
  if (targetTs >= latest.ts) throw new Error('target time is not in the past');
  let n = latest.n - Math.round((latest.ts - targetTs) / 12);
  if (n < 1) n = 1;
  const tsOf = async (b: number) => Number(BigInt((await rpc(probe.url, 'eth_getBlockByNumber', [`0x${b.toString(16)}`, false])).timestamp));
  // Walk to the first block at or after the target (the ceiling), then step back while the
  // previous block is still at or after it, so block n is that first block and n-1 is before it.
  let ts = await tsOf(n);
  let guard = 0;
  while (ts < targetTs && guard++ < 200) { n++; ts = await tsOf(n); }
  if (guard >= 200) throw new Error(`could not bracket Ethereum block for timestamp ${targetTs}`);
  while (n > 0 && (await tsOf(n - 1)) >= targetTs) { n--; ts = await tsOf(n); if (guard++ >= 200) break; }
  if (guard >= 200) throw new Error(`could not bracket Ethereum block for timestamp ${targetTs}`);
  const prevTs = n > 0 ? await tsOf(n - 1) : -Infinity;
  const beforeSec = targetTs - prevTs, afterSec = ts - targetTs;
  if (beforeSec < 0 || afterSec < 0) throw new Error(`Ethereum blocks do not bracket timestamp ${targetTs}`);
  const tie = beforeSec === afterSec;
  // On a tie take the earlier block (floor), deterministically.
  const block = beforeSec <= afterSec ? n - 1 : n;
  const ag = await agreed('ethereum', block, false);
  const chosenTs = block === n ? ts : prevTs;
  if (ag.view.ts !== chosenTs) throw new Error(`Ethereum block ${block} timestamp ${ag.view.ts} is not the bracketing timestamp ${chosenTs}`);
  // Self-check: the chosen block is at least as near the target as both of its own neighbours.
  const prevNeighbourTs = block > 0 ? await tsOf(block - 1) : -Infinity;
  const nextNeighbourTs = block < latest.n ? await tsOf(block + 1) : Infinity;
  const chosenDist = Math.abs(ag.view.ts - targetTs);
  if (chosenDist > Math.abs(prevNeighbourTs - targetTs) || chosenDist > Math.abs(nextNeighbourTs - targetTs)) {
    throw new Error(`nearest-Ethereum self-check failed for timestamp ${targetTs}: block ${block} (${ag.view.ts}) is not at least as near as its neighbours ${prevNeighbourTs} and ${nextNeighbourTs}`);
  }
  return { block, ag, tie, beforeSec, afterSec, floorBlock: n - 1, floorTs: prevTs, ceilBlock: n, ceilTs: ts };
}

// ------------------------------------------------------------------ plans

type Kind = 'unit' | 'tip_confusion' | 'later_block' | 'later_tip' | 'l2_vs_l1' | 'polygon_tip' | 'transfer_cost';
interface Plan { kind: Kind; chain: ChainKey; block: number; other?: number }

const PLANS: Plan[] = [
  // unit: the base fee in gwei; worse answer is the wei figure labelled gwei
  { kind: 'unit', chain: 'ethereum', block: 26_679_076 },
  { kind: 'unit', chain: 'ethereum', block: 26_629_076 },
  { kind: 'unit', chain: 'ethereum', block: 26_609_076 },
  { kind: 'unit', chain: 'base', block: 73_944_304 },
  { kind: 'unit', chain: 'base', block: 73_939_304 },
  { kind: 'unit', chain: 'arbitrum', block: 535_755_071 },
  { kind: 'unit', chain: 'optimism', block: 161_110_735 },
  { kind: 'unit', chain: 'polygon', block: 99_511_482 },
  { kind: 'unit', chain: 'avalanche', block: 103_809_899 },

  // tip_confusion: the median priority fee; worse answer is the base fee
  { kind: 'tip_confusion', chain: 'ethereum', block: 26_579_076 },
  { kind: 'tip_confusion', chain: 'ethereum', block: 26_649_076 },
  { kind: 'tip_confusion', chain: 'ethereum', block: 26_569_076 },
  { kind: 'tip_confusion', chain: 'ethereum', block: 26_619_076 },
  { kind: 'tip_confusion', chain: 'bsc', block: 140_916_600 },
  { kind: 'tip_confusion', chain: 'bsc', block: 140_616_700 },
  { kind: 'tip_confusion', chain: 'base', block: 73_849_304 },
  { kind: 'tip_confusion', chain: 'optimism', block: 161_180_735 },
  { kind: 'tip_confusion', chain: 'polygon', block: 99_316_482 },

  // later_block: the base fee at the asked block; worse answer is a much later block's base fee
  { kind: 'later_block', chain: 'ethereum', block: 26_669_076, other: 26_684_076 },
  { kind: 'later_block', chain: 'ethereum', block: 26_589_076, other: 26_674_076 },
  { kind: 'later_block', chain: 'base', block: 73_889_304, other: 73_942_704 },
  { kind: 'later_block', chain: 'base', block: 73_909_304, other: 73_947_304 },
  { kind: 'later_block', chain: 'arbitrum', block: 534_395_071, other: 535_220_071 },
  { kind: 'later_block', chain: 'optimism', block: 161_070_735, other: 161_110_735 },
  { kind: 'later_block', chain: 'optimism', block: 161_150_735, other: 161_190_635 },
  { kind: 'later_block', chain: 'avalanche', block: 103_739_899, other: 103_838_899 },
  { kind: 'later_block', chain: 'avalanche', block: 103_809_899, other: 103_836_899 },

  // later_tip: the median priority fee at the asked block; worse answer is a much later block's
  { kind: 'later_tip', chain: 'bsc', block: 140_616_700, other: 140_886_700 },
  { kind: 'later_tip', chain: 'polygon', block: 99_316_482, other: 99_511_482 },
  { kind: 'later_tip', chain: 'polygon', block: 99_396_482, other: 99_511_482 },

  // l2_vs_l1: a rollup's own base fee; worse answer is Ethereum mainnet's base fee at the same time
  { kind: 'l2_vs_l1', chain: 'base', block: 73_909_304 },
  { kind: 'l2_vs_l1', chain: 'base', block: 73_947_304 },
  { kind: 'l2_vs_l1', chain: 'base', block: 73_942_404 },
  { kind: 'l2_vs_l1', chain: 'base', block: 73_942_104 },
  { kind: 'l2_vs_l1', chain: 'arbitrum', block: 535_785_071 },
  { kind: 'l2_vs_l1', chain: 'arbitrum', block: 535_605_071 },
  { kind: 'l2_vs_l1', chain: 'optimism', block: 161_110_735 },
  { kind: 'l2_vs_l1', chain: 'optimism', block: 161_190_635 },

  // polygon_tip: typical total gas price on Polygon PoS; worse answer quotes the base fee alone
  { kind: 'polygon_tip', chain: 'polygon', block: 99_516_382 },
  { kind: 'polygon_tip', chain: 'polygon', block: 99_514_482 },
  { kind: 'polygon_tip', chain: 'polygon', block: 99_506_482 },
  { kind: 'polygon_tip', chain: 'polygon', block: 99_496_482 },
  { kind: 'polygon_tip', chain: 'polygon', block: 99_316_482 },

  // transfer_cost: native-coin cost of a standard 21,000-gas transfer; worse answer slips a unit
  { kind: 'transfer_cost', chain: 'ethereum', block: 26_669_076 },
  { kind: 'transfer_cost', chain: 'ethereum', block: 26_649_076 },
  { kind: 'transfer_cost', chain: 'ethereum', block: 26_599_076 },
  { kind: 'transfer_cost', chain: 'bsc', block: 140_916_600 },
  { kind: 'transfer_cost', chain: 'bsc', block: 140_886_700 },
  { kind: 'transfer_cost', chain: 'polygon', block: 99_511_482 },
  { kind: 'transfer_cost', chain: 'polygon', block: 99_496_482 },
  { kind: 'transfer_cost', chain: 'base', block: 73_929_304 },
];

// ------------------------------------------------------------------ build

interface Case {
  plan: Plan;
  ag: Agreed;
  /** The asked quantity and the later / other block it is confused with. */
  later: { block: number; ag: Agreed } | null;
  eth: NearestEth | null;
}

/** Rows are recent readings: every block a row quotes must fall inside December 2026. */
const DEC_START = Math.floor(Date.parse('2026-12-01T00:00:00Z') / 1000);
const DEC_END = Math.floor(Date.parse('2027-01-01T00:00:00Z') / 1000);
const inDecember = (ts: number) => ts >= DEC_START && ts < DEC_END;

const latestEthHdr = await rpc(CHAINS.ethereum.providers[0]!.url, 'eth_getBlockByNumber', ['latest', false]);
const latestEth = { n: Number(BigInt(latestEthHdr.number)), ts: Number(BigInt(latestEthHdr.timestamp)) };

const PROGRESS = process.env.PROGRESS === '1';
const cases: Case[] = [];
const dropped: unknown[] = [];
for (const [planIndex, p] of PLANS.entries()) {
  if (PROGRESS) console.error(`[${planIndex + 1}/${PLANS.length}] ${p.kind} ${p.chain} ${p.block}${p.other ? ` -> ${p.other}` : ''}`);
  const cfg = CHAINS[p.chain];
  const wantTip = cfg.feeHistory && p.kind !== 'later_block';
  try {
    const ag = await agreed(p.chain, p.block, wantTip);
    if (ag.check && !ag.check.same) { dropped.push({ ...p, why: `check ${ag.check.provider.org} (${new URL(ag.check.provider.url).host}) disagrees` }); continue; }
    const v = ag.view;
    if (!inDecember(v.ts)) { dropped.push({ ...p, why: `asked block is not a December 2026 reading (${new Date(v.ts * 1000).toISOString()})` }); continue; }
    if (p.kind === 'unit' && v.baseW === 0n) { dropped.push({ ...p, why: 'base fee is zero' }); continue; }
    if ((p.kind === 'tip_confusion' || p.kind === 'later_tip' || p.kind === 'polygon_tip' || p.kind === 'transfer_cost') && (v.tipW === null || v.tipW === 0n)) {
      dropped.push({ ...p, why: 'no positive median priority fee' }); continue;
    }
    if (p.kind === 'tip_confusion' && v.tipW === v.baseW) { dropped.push({ ...p, why: 'tip equals base fee' }); continue; }
    let later: { block: number; ag: Agreed } | null = null;
    if (p.kind === 'later_block' || p.kind === 'later_tip') {
      if (p.other === undefined || p.other <= p.block) { dropped.push({ ...p, why: 'no later block' }); continue; }
      const lg = await agreed(p.chain, p.other, p.kind === 'later_tip');
      if (lg.check && !lg.check.same) { dropped.push({ ...p, why: `later-block check ${lg.check.provider.org} disagrees` }); continue; }
      if (!inDecember(lg.view.ts)) { dropped.push({ ...p, why: `later block is not a December 2026 reading (${new Date(lg.view.ts * 1000).toISOString()})` }); continue; }
      if (p.kind === 'later_block' && lg.view.baseW === v.baseW) { dropped.push({ ...p, why: 'later block has the same base fee' }); continue; }
      if (p.kind === 'later_tip' && lg.view.tipW === v.tipW) { dropped.push({ ...p, why: 'later block has the same median priority fee' }); continue; }
      later = { block: p.other, ag: lg };
    }
    let eth: NearestEth | null = null;
    if (p.kind === 'l2_vs_l1') {
      eth = await nearestEthereum(v.ts, latestEth);
      if (eth.ag.check && !eth.ag.check.same) { dropped.push({ ...p, why: `Ethereum check ${eth.ag.check.provider.org} disagrees` }); continue; }
      if (!inDecember(eth.ag.view.ts)) { dropped.push({ ...p, why: `Ethereum block is not a December 2026 reading (${new Date(eth.ag.view.ts * 1000).toISOString()})` }); continue; }
      if (eth.ag.view.baseW === v.baseW) { dropped.push({ ...p, why: 'L2 and L1 base fees are equal' }); continue; }
    }
    cases.push({ plan: p, ag, later, eth });
  } catch (err) {
    dropped.push({ ...p, why: (err as Error).message.slice(0, 220) });
  }
  await sleep(120); // be gentle with public endpoints
}

// ------------------------------------------------------------------ text

const comma = (n: bigint) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const commaDecimal = (s: string) => {
  const [whole, frac] = s.split('.');
  const w = (whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac ? `${w}.${frac}` : w;
};
const gwei = (w: bigint) => formatUnits(w, 9);
const native = (w: bigint) => formatUnits(w, 18);
const stamp = (ts: number) => `${new Date(ts * 1000).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
const host = (p: Provider) => new URL(p.url).host;

function sourceText(c: Case): string {
  const cfg = CHAINS[c.plan.chain];
  const v = c.ag.view;
  const withTip = cfg.feeHistory && v.tipW !== null;
  const fields = withTip
    ? 'the block hash, base fee, gas used, gas limit, timestamp and reward percentile'
    : 'the block hash, base fee, gas used, gas limit and timestamp';
  const check = c.ag.check
    ? (c.ag.check.same ? `a third provider (${c.ag.check.provider.org}: ${host(c.ag.check.provider)}) returned the same` : '')
    : 'no third provider answered the check';
  const read = withTip ? 'block header and eth_feeHistory' : 'block header';
  return `Read from the ${read} on two RPC providers run by different organisations (${c.ag.pair[0].org}: ${host(c.ag.pair[0])}; ${c.ag.pair[1].org}: ${host(c.ag.pair[1])}), which agree exactly on ${fields}; ${check}. ${cfg.explorer}/${c.plan.block}`;
}

const SCEN = [
  'A treasury analyst reconciling a week of transfers pulled {chain} block {block} ({time}).',
  'Reconciling a week of stablecoin transfers, a treasury analyst exported {chain} block {block} ({time}).',
  'At {chain} block {block} ({time}), a grants manager needs the transaction fee level for a payout report.',
  'While budgeting an airdrop, a DAO operations lead exported {chain} block {block} ({time}).',
  'A wallet team is back-filling its fee estimator from {chain} block {block} ({time}).',
  'A mobile wallet\'s QA run captured {chain} block {block} ({time}) as its reference point.',
  'An auditor sampling bridge relayer costs picked {chain} block {block} ({time}).',
  'A bridge operator\'s cost audit stopped at {chain} block {block} ({time}).',
  'A payroll script that pays contractors in stablecoins logged {chain} block {block} ({time}).',
  'A gas-tracking dashboard is missing its {chain} reading for block {block} ({time}).',
  'The gas-tracking dashboard has a gap at {chain} block {block} ({time}).',
  'An incident review of a stuck transaction looks at {chain} block {block} ({time}).',
  'An on-call engineer debugging a reverted swap opened {chain} block {block} ({time}).',
  'A tax accountant valuing crypto transfer expenses noted {chain} block {block} ({time}).',
  'A regression test for our fee oracle replays {chain} block {block} ({time}).',
  'A continuous-integration job checks the fee oracle against {chain} block {block} ({time}).',
  'A research note on network congestion charts {chain} block {block} ({time}).',
  'An economics researcher plotting block fullness marked {chain} block {block} ({time}).',
  'A smart-contract wallet\'s cost estimate cites {chain} block {block} ({time}).',
  'An MEV bot\'s post-mortem references {chain} block {block} ({time}).',
  'A court exhibit about on-chain payments points to {chain} block {block} ({time}).',
  'A payment processor reconciling merchant settlements checks {chain} block {block} ({time}).',
  'A merchant-services team audited its settlement costs at {chain} block {block} ({time}).',
  'A proof-of-reserves report footnotes {chain} block {block} ({time}).',
  'A hackathon team testing a fee tracker picked {chain} block {block} ({time}).',
  'During a live demo, a developer relations engineer walked through {chain} block {block} ({time}).',
  'A journalist verifying a claim about high fees screenshotted {chain} block {block} ({time}).',
  'A compliance officer reviewing a customer\'s transfers selected {chain} block {block} ({time}).',
  'A liquidation bot\'s logs include {chain} block {block} ({time}).',
  'A university course exercise asks about {chain} block {block} ({time}).',
  'A teaching assistant grading homework opened {chain} block {block} ({time}).',
  'A custody provider\'s monthly cost report lists {chain} block {block} ({time}).',
  'A startup\'s CFO wants a sanity check on {chain} block {block} ({time}).',
  'A data engineer rebuilding a fee table needs {chain} block {block} ({time}).',
  'An analytics intern exported {chain} block {block} ({time}) for a cost spreadsheet.',
  'A market maker\'s settlement report flags {chain} block {block} ({time}).',
  'An investigator tracing a scam payout flagged {chain} block {block} ({time}).',
  'A protocol\'s fee-switch proposal quotes {chain} block {block} ({time}).',
  'A cross-chain bridge\'s accounting notes {chain} block {block} ({time}).',
  'A validator operator\'s dashboard records {chain} block {block} ({time}).',
  'An exchange\'s withdrawal batch was mined around {chain} block {block} ({time}).',
  'A DeFi researcher\'s notebook lists {chain} block {block} ({time}).',
  'A bug report about overpaid fees attaches {chain} block {block} ({time}).',
  'A procurement team comparing settlement costs selected {chain} block {block} ({time}).',
  'A vendor-selection panel reviewed {chain} block {block} ({time}) when scoring settlement providers.',
  'A fintech\'s fee-disclosure draft cites {chain} block {block} ({time}).',
  'A bounty hunter\'s report references {chain} block {block} ({time}).',
  'An insurance claim for failed transactions cites {chain} block {block} ({time}).',
  'A teacher preparing a lesson on blockchain fees pulled {chain} block {block} ({time}).',
  'A foundation\'s grant report mentions {chain} block {block} ({time}).',
  'A token launch\'s post-mortem examines {chain} block {block} ({time}).',
  'A treasury dashboard\'s tooltip points to {chain} block {block} ({time}).',
  'A bank\'s digital-assets team reviewed {chain} block {block} ({time}).',
  'A security audit\'s cost appendix lists {chain} block {block} ({time}).',
  'A startup founder comparing chains saved {chain} block {block} ({time}).',
  'A settlement engineer\'s runbook uses {chain} block {block} ({time}).',
  'A data-science notebook filters transactions from {chain} block {block} ({time}).',
  'A payment gateway\'s incident timeline includes {chain} block {block} ({time}).',
  'A community moderator fact-checking a post pulled {chain} block {block} ({time}).',
  'A trading desk\'s transaction-cost analysis covers {chain} block {block} ({time}).',
  'A nonprofit\'s donation report cites {chain} block {block} ({time}).',
  'A student\'s thesis appendix lists {chain} block {block} ({time}).',
  'A wallet provider\'s changelog tests {chain} block {block} ({time}).',
  'A consultant\'s benchmark memo compares {chain} block {block} ({time}).',
  'A game studio\'s economy report cites {chain} block {block} ({time}).',
  'A loyalty-points pilot\'s audit trail includes {chain} block {block} ({time}).',
  'A treasury committee\'s minutes reference {chain} block {block} ({time}).',
  'A block explorer\'s QA checklist includes {chain} block {block} ({time}).',
  'A startup\'s board deck quotes {chain} block {block} ({time}).',
  'An angel investor\'s due-diligence file holds {chain} block {block} ({time}).',
  'A payments regulator\'s briefing note cites {chain} block {block} ({time}).',
  'A hackathon judge\'s sample run uses {chain} block {block} ({time}).',
  'A researcher\'s replication package includes {chain} block {block} ({time}).',
] as const;

const ASKS: Record<Kind, (c: Case) => string[]> = {
  unit: () => [
    'What was the base fee per gas at that block, in gwei?',
    'Give the block\'s base fee per gas in gwei.',
    'Report the base fee per gas at that block, in gwei.',
    'What base fee per gas did the protocol set for that block, in gwei?',
    'State the block\'s base fee per gas, in gwei.',
    'How many gwei was the base fee per gas at that block?',
    'Express that block\'s base fee per gas in gwei.',
    'What base fee per gas applied to that block? Answer in gwei.',
    'In gwei, what was the base fee per gas for that block?',
    'Tell me the base fee per gas at that block, in gwei.',
  ],
  tip_confusion: () => [
    'What was the median priority fee (tip) per gas paid in that block, in gwei?',
    'Give the block\'s median priority fee (tip) per gas, in gwei.',
    'What priority fee (tip) per gas did the median transaction in that block pay, in gwei?',
    'In gwei, what was the median priority fee (tip) per gas in that block?',
    'State the median priority fee (tip) per gas for that block, in gwei.',
    'How many gwei was the block\'s median priority fee (tip)?',
    'Report the median priority fee (tip) per gas that transactions paid in that block, in gwei.',
    'What tip per gas did the typical transaction in that block pay, in gwei?',
    'Express the block\'s median priority fee (tip) per gas in gwei.',
  ],
  later_block: () => [
    'What was the base fee per gas at that block, in gwei?',
    'Give the base fee per gas at that block, in gwei.',
    'Report the base fee per gas for that block, in gwei.',
    'State the base fee per gas at that block, in gwei.',
    'In gwei, what was the base fee per gas at that block?',
    'How many gwei was the base fee per gas at that block?',
    'What base fee per gas did the block carry? Answer in gwei.',
    'Express the block\'s base fee per gas in gwei.',
    'Tell me the base fee per gas at that block, in gwei.',
  ],
  later_tip: () => [
    'What was the median priority fee (tip) per gas paid in that block, in gwei?',
    'Give the block\'s median priority fee (tip) per gas, in gwei.',
    'Report the median priority fee (tip) per gas for that block, in gwei.',
    'In gwei, what was the block\'s median priority fee (tip) per gas?',
  ],
  l2_vs_l1: (c) => {
    const l = CHAINS[c.plan.chain].label;
    return [
      `What was the base fee per gas on ${l} at that block, in gwei?`,
      `Give ${l}'s own base fee per gas at that block, in gwei.`,
      `Report the base fee per gas that ${l} itself set for that block, in gwei.`,
      `In gwei, what was ${l}'s own base fee per gas at that block?`,
      `State the base fee per gas ${l} set for that block, in gwei.`,
      `How many gwei was ${l}'s base fee per gas at that block?`,
      `What base fee per gas did ${l} apply to that block? Answer in gwei.`,
      `Express ${l}'s base fee per gas at that block in gwei.`,
      `Tell me ${l}'s own base fee per gas at that block, in gwei.`,
    ];
  },
  polygon_tip: () => [
    'What was the typical total gas price (base fee plus median priority fee) paid in that block, in gwei?',
    'Give the typical gas price a transaction paid in that block, base fee plus median priority fee, in gwei.',
    'What gas price per gas did a typical transaction pay in that block, including the priority fee, in gwei?',
    'In gwei, what was the typical total gas price (base fee plus median priority fee) in that block?',
    'State the typical gas price in that block: base fee plus median priority fee, in gwei.',
    'How many gwei did a typical transaction pay per gas in that block, base fee plus priority fee?',
  ],
  transfer_cost: (c) => {
    const coin = CHAINS[c.plan.chain].coin;
    return [
      `What would a standard 21,000-gas transfer have cost at that block's typical fee level, in ${coin}?`,
      `At that block's fee level, what did a standard 21,000-gas transfer cost, in ${coin}?`,
      `Give the cost of a standard 21,000-gas transfer at that block's typical fee, in ${coin}.`,
      `In ${coin}, what did a standard 21,000-gas transfer cost at that block's fee level?`,
      `What was the ${coin} cost of a standard 21,000-gas transfer at the block's typical fee?`,
      `State the cost in ${coin} of a standard 21,000-gas transfer at that block's fee level.`,
      `How much ${coin} would a standard 21,000-gas transfer have cost at that block's typical fee?`,
      `Tell me what a standard 21,000-gas transfer cost in ${coin} at that block's fee level.`,
    ];
  },
};

// Each scenario sentence and each ask is used once; rows take them in salted-hash order.
const scenOrder = byHash(SCEN.map((_, i) => i), (i) => `scen|${i}`);
let scenUsed = 0;
const askUsed = new Map<Kind, number>();

const counts: Record<string, number> = {};
const manifest: unknown[] = [];
const ordered = byHash(cases, (c) => `${c.plan.kind}|${c.plan.chain}|${c.plan.block}|${c.plan.other ?? ''}`);
for (const c of ordered) {
  const p = c.plan, cfg = CHAINS[p.chain], v = c.ag.view;
  const time = stamp(v.ts);
  const block = comma(BigInt(p.block));
  const scenIdx = scenOrder[scenUsed++ % scenOrder.length]!;
  const scenario = SCEN[scenIdx]!.replaceAll('{chain}', cfg.label).replaceAll('{block}', block).replaceAll('{time}', time);
  const asks = ASKS[p.kind](c);
  const askIdx = askUsed.get(p.kind) ?? 0;
  askUsed.set(p.kind, askIdx + 1);
  const askOrder = byHash(asks.map((_, i) => i), (i) => `ask|${p.kind}|${i}`);
  const ask = asks[askOrder[askIdx % askOrder.length]!]!;
  const prompt = `${scenario} ${ask}`;

  const baseG = gwei(v.baseW), baseWei = comma(v.baseW);
  const tipW = v.tipW ?? 0n;
  const tipG = gwei(tipW), tipWei = comma(tipW);
  const effW = v.baseW + tipW;
  const effG = gwei(effW);
  const gasLine = `The block used ${comma(v.gasUsed)} of ${comma(v.gasLimit)} gas.`;
  const tipLine = v.tipW === null
    ? ''
    : `Its median priority fee (eth_feeHistory, 50th percentile) was ${tipG} gwei, so a typical transaction paid ${effG} gwei. `;
  const head = `${cfg.label} block ${block} (${time})`;
  const src = sourceText(c);

  let truth: string, chosen: string, rejected: string;
  switch (p.kind) {
    case 'unit': {
      truth = `${head}: the base fee per gas was ${baseG} gwei (${baseWei} wei). ${gasLine} ${tipLine}${src}`;
      chosen = `Base fee ${baseG} gwei at ${head}.`;
      rejected = `Base fee ${baseWei} gwei at ${head}.`;
      break;
    }
    case 'tip_confusion': {
      truth = `${head}: the median priority fee (tip) was ${tipG} gwei (${tipWei} wei), the 50th-percentile reward from eth_feeHistory for that block. Its base fee per gas was ${baseG} gwei, so a typical transaction paid ${effG} gwei (base fee plus tip). ${gasLine} ${src}`;
      chosen = `Median priority fee ${tipG} gwei at ${head}, on top of a ${baseG} gwei base fee.`;
      rejected = `Median priority fee ${baseG} gwei at ${head}.`;
      break;
    }
    case 'later_block': {
      const lv = c.later!.ag.view;
      const lG = gwei(lv.baseW), lTime = stamp(lv.ts);
      truth = `${head}: the base fee per gas was ${baseG} gwei (${baseWei} wei). ${gasLine} ${tipLine}(At the much later ${cfg.label} block ${comma(BigInt(c.later!.block))} (${lTime}), the base fee was ${lG} gwei, but that is not the asked block.) ${src}`;
      chosen = `Base fee ${baseG} gwei at ${head}.`;
      rejected = `Base fee ${lG} gwei at ${head}.`;
      break;
    }
    case 'later_tip': {
      const lv = c.later!.ag.view;
      const lG = gwei(lv.tipW ?? 0n), lTime = stamp(lv.ts);
      truth = `${head}: the median priority fee (tip) was ${tipG} gwei (${tipWei} wei), the 50th-percentile reward from eth_feeHistory for that block. Its base fee per gas was ${baseG} gwei. (At the much later ${cfg.label} block ${comma(BigInt(c.later!.block))} (${lTime}), the median priority fee was ${lG} gwei, but that is not the asked block.) ${src}`;
      chosen = `Median priority fee ${tipG} gwei at ${head}.`;
      rejected = `Median priority fee ${lG} gwei at ${head}.`;
      break;
    }
    case 'l2_vs_l1': {
      const ev = c.eth!.ag.view;
      const eG = gwei(ev.baseW), eTime = stamp(ev.ts), eBlock = comma(BigInt(c.eth!.block));
      const eNear = c.eth!.tie
        ? `one of the two equally near Ethereum mainnet blocks: ${c.eth!.beforeSec} s before and ${c.eth!.afterSec} s after that timestamp, the tie broken to the earlier block`
        : `the nearest Ethereum mainnet block to that timestamp`;
      truth = `${head}: ${cfg.label}'s own base fee per gas was ${baseG} gwei (${baseWei} wei). ${gasLine} ${tipLine}Ethereum mainnet's base fee at the same time (block ${eBlock}, ${eTime}, ${eNear}) was ${eG} gwei; that is a different chain's fee. ${src}`;
      chosen = `Base fee ${baseG} gwei on ${cfg.label} at block ${block} (${time}), the rollup's own execution fee.`;
      rejected = `Base fee ${eG} gwei on ${cfg.label} at block ${block} (${time}).`;
      break;
    }
    case 'polygon_tip': {
      truth = `${head}: the typical gas price was ${effG} gwei = base fee ${baseG} gwei + median priority fee ${tipG} gwei (eth_feeHistory, 50th percentile). Polygon PoS's priority fee is a large part of the fee, so the base fee alone (${baseG} gwei) understates the gas price. ${gasLine} ${src}`;
      chosen = `Typical gas price ${effG} gwei at ${head}: ${baseG} gwei base fee plus a ${tipG} gwei median priority fee.`;
      rejected = `Gas price ${baseG} gwei at ${head}.`;
      break;
    }
    case 'transfer_cost': {
      const tW = 21_000n * effW;
      const tNative = native(tW);
      // The exact gwei figure of 21,000 x the effective price, as a decimal string.
      const tGweiComma = commaDecimal(formatUnits(tW, 9));
      const slipIsWei = h(`slip|${p.chain}|${p.block}`).charCodeAt(0) % 2 === 0;
      truth = `${head}: a standard 21,000-gas transfer paying the block's base fee (${baseG} gwei) plus its median priority fee (${tipG} gwei), i.e. ${effG} gwei, cost ${tNative} ${cfg.coin} (21,000 × ${effG} gwei = ${tGweiComma} gwei). The cost is given in ${cfg.coin}, the chain's native coin; no US-dollar figure is given. ${gasLine} ${src}`;
      chosen = `A standard 21,000-gas transfer cost ${tNative} ${cfg.coin} at ${head}, at the block's typical fee of ${effG} gwei.`;
      rejected = slipIsWei
        ? `A standard 21,000-gas transfer cost ${comma(tW)} ${cfg.coin} at ${head}.`
        : `A standard 21,000-gas transfer cost ${tGweiComma} ${cfg.coin} at ${head}.`;
      break;
    }
  }

  if (prompt.length > 380) { dropped.push({ ...p, why: `prompt too long (${prompt.length})` }); continue; }
  if (chosen === rejected || truth === rejected) { dropped.push({ ...p, why: 'chosen/rejected/truth collide' }); continue; }

  process.stdout.write(`${JSON.stringify({
    prompt, truth, chosen, rejected, label_kind: 'preference_pair', intent_id: 'GAS_PRICE_GENERAL',
    provenance: {
      source_kind: cfg.feeHistory && v.tipW !== null ? 'block_header_and_fee_history' : 'block_header',
      source_url: `${cfg.explorer}/${p.block}`,
    },
  })}\n`);
  counts[`${p.kind}/${p.chain}`] = (counts[`${p.kind}/${p.chain}`] ?? 0) + 1;
  manifest.push({
    kind: p.kind, chain: p.chain, block: p.block, time_utc: new Date(v.ts * 1000).toISOString(), base_wei: v.baseW.toString(),
    tip_wei: v.tipW === null ? null : v.tipW.toString(), gas_used: v.gasUsed.toString(), gas_limit: v.gasLimit.toString(),
    block_hash: v.hash, other_block: p.other ?? null,
    other_base_wei: c.later ? c.later.ag.view.baseW.toString() : null,
    other_tip_wei: c.later && c.later.ag.view.tipW !== null ? c.later.ag.view.tipW.toString() : null,
    eth_block: c.eth ? c.eth.block : null,
    eth_block_time_utc: c.eth ? new Date(c.eth.ag.view.ts * 1000).toISOString() : null,
    eth_base_wei: c.eth ? c.eth.ag.view.baseW.toString() : null,
    eth_tie: c.eth ? c.eth.tie : null,
    eth_before_sec: c.eth ? c.eth.beforeSec : null,
    eth_after_sec: c.eth ? c.eth.afterSec : null,
    eth_floor_block: c.eth ? c.eth.floorBlock : null,
    eth_floor_time_utc: c.eth ? new Date(c.eth.floorTs * 1000).toISOString() : null,
    eth_ceil_block: c.eth ? c.eth.ceilBlock : null,
    eth_ceil_time_utc: c.eth ? new Date(c.eth.ceilTs * 1000).toISOString() : null,
    agreed_by: c.ag.pair.map((x) => `${x.org} (${host(x)})`),
    check: c.ag.check ? { org: c.ag.check.provider.org, host: host(c.ag.check.provider), agrees: c.ag.check.same } : null,
    prompt_chars: prompt.length,
  });
}

console.error(JSON.stringify({
  batch: SALT, rows: manifest.length, plans: PLANS.length,
  chains: Object.fromEntries(Object.entries(CHAINS).map(([k, c]) => [k, { label: c.label, fee_history: c.feeHistory, pair: c.providers.slice(0, 2).map((x) => `${x.org} (${host(x)})`), checks: c.providers.slice(2).map((x) => `${x.org} (${host(x)})`) }])),
}));
console.error(JSON.stringify(counts));
console.error(JSON.stringify({ dropped }));
console.error(JSON.stringify(manifest));
