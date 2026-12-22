/**
 * Builds evaluation-pool rows for ONCHAIN_METRIC_VERIFY_GENERAL: the native-coin balance (in gwei) or
 * the nonce of an address at a stated block on Ethereum mainnet, Polygon PoS or Arbitrum One.
 *
 * Every value, the truth's and the worse answer's alike, is read at its block with eth_getBalance and
 * eth_getTransactionCount from two state-archive endpoints run by different providers, which must
 * agree exactly (src/truth/balance.ts, the code behind Truvian's truth API). Each truth is then read
 * once more from a further endpoint run by a third provider: a case it contradicts is dropped, and a
 * check that does not answer is recorded in the manifest. Historical state never changes, so a
 * truth stays right for as long as the chain exists.
 *
 * Cases, each with the mistake it invites as the worse answer:
 *   - later_block:   worse answer gives the address's balance at a later block, as if at the asked one,
 *   - unit:          worse answer gives the right amount in the wrong unit (the ETH or POL figure, or
 *                    the wei figure, labelled gwei),
 *   - chain:         a Polygon question; worse answer reads the same address and block number on
 *                    Ethereum mainnet,
 *   - before_deploy: a block before the contract was deployed, when the balance was 0; worse answer
 *                    gives a later, non-zero balance,
 *   - nonce:         a transaction-count question; worse answer gives the nonce at a later block.
 *
 * Addresses are public contracts (named) and busy externally owned accounts (not named: a label
 * from an explorer is a claim this batch does not check).
 *
 *   BATCH=onchain-batch1 npx tsx src/scripts/build-onchain-metric-pool.ts > evaluator/pool-registry/onchain-metric-batch1.jsonl 2> evaluator/pool-registry/onchain-metric-batch1.manifest.local
 */
import { createHash } from 'node:crypto';
import { createPublicClient, formatUnits, getAddress, http } from 'viem';
import { arbitrum, mainnet, polygon } from 'viem/chains';
import { balanceAt, parseBalanceQuery, type TruthChain } from '../truth/balance.js';

const SALT = process.env.BATCH ?? 'onchain-batch1';
const h = (s: string) => createHash('sha256').update(`${SALT}|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => h(key(a)).localeCompare(h(key(b))));

const LABEL: Record<TruthChain, string> = { ethereum: 'Ethereum mainnet', polygon: 'Polygon PoS', arbitrum: 'Arbitrum One' };
const COIN: Record<TruthChain, string> = { ethereum: 'ETH', polygon: 'POL', arbitrum: 'ETH' };
const COIN_LONG: Record<TruthChain, string> = { ethereum: 'ETH', polygon: 'POL (formerly MATIC)', arbitrum: 'ETH' };
const EXPLORER: Record<TruthChain, string> = { ethereum: 'https://etherscan.io', polygon: 'https://polygonscan.com', arbitrum: 'https://arbiscan.io' };

// A further state archive per chain, run by a provider other than the two the truth comes from.
const CHECKS: Record<TruthChain, string[]> = {
  ethereum: ['https://eth-mainnet.public.blastapi.io', 'https://eth-pokt.nodies.app', 'https://eth.drpc.org', 'https://gateway.tenderly.co/public/mainnet'],
  polygon: ['https://polygon-mainnet.gateway.tatum.io', 'https://polygon.gateway.tenderly.co', 'https://1rpc.io/matic'],
  arbitrum: ['https://arbitrum.gateway.tenderly.co', 'https://api.zan.top/arb-one', 'https://arbitrum.meowrpc.com'],
};
const VIEM = { ethereum: mainnet, polygon, arbitrum } as const;

// ------------------------------------------------------------------ cases

type Kind = 'later_block' | 'unit' | 'chain' | 'before_deploy' | 'nonce';
interface Plan { kind: Kind; chain: TruthChain; address: string; name?: string; block: number; other?: number }

const C = {
  deposit: { address: '0x00000000219ab540356cBB839Cbe05303d7705Fa', name: 'the Ethereum beacon-chain deposit contract' },
  weth: { address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', name: 'the WETH9 contract' },
  arbBridge: { address: '0x8315177aB297bA92A06054cE80a67Ed4DBd7ed3a', name: 'the Arbitrum One bridge contract' },
  opBridge: { address: '0x99C9fc46f92E8a1c0deC1b1747d010903E884bE1', name: 'the OP Mainnet L1 standard bridge' },
  polyPredicate: { address: '0x8484Ef722627bf18ca5Ae6BcF031c23E6e922B30', name: 'the Polygon PoS bridge\'s Ether predicate' },
  ef: { address: '0xde0B295669a9FD93d5F28D9Ec85E40f4cb697BAe', name: 'the Ethereum Foundation\'s multisig' },
  steth: { address: '0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84', name: 'Lido\'s stETH contract' },
  basePortal: { address: '0x49048044D57e1C92A77f79988d21Fa8fAF74E97e', name: 'Base\'s OptimismPortal contract' },
  zksync: { address: '0x32400084C286CF3E17e7B677ea9583e60a000324', name: 'the ZKsync Era diamond proxy' },
  wpol: { address: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270', name: 'the wrapped POL (WMATIC) contract' },
  arbWeth: { address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', name: 'the WETH contract on Arbitrum One' },
} as const;
const EOA = {
  a: '0x28C6c06298d514Db089934071355E5743bf21d60',
  b: '0xA9D1e08C7793af67e9d92fe308d5697FB81d3E43',
  c: '0xF977814e90dA44bFA03b6295A0616a897441aceC',
  d: '0xd24400ae8BfEBb18cA49Be86258a3C749cf46853',
  e: '0xB38e8c17e38363aF6EbdCb3dAE12e0243582891D',
  f: '0x21a31Ee1afC51d94C2eFcCAa2092aD1028285549',
} as const;

const PLANS: Plan[] = [
  // later_block: the balance moved between the asked block and a later one
  { kind: 'later_block', chain: 'ethereum', ...C.deposit, block: 15_537_393, other: 17_034_870 },
  { kind: 'later_block', chain: 'ethereum', ...C.weth, block: 13_000_000, other: 14_000_000 },
  { kind: 'later_block', chain: 'ethereum', ...C.arbBridge, block: 16_000_000, other: 18_000_000 },
  { kind: 'later_block', chain: 'ethereum', ...C.opBridge, block: 19_426_587, other: 21_000_000 },
  { kind: 'later_block', chain: 'ethereum', ...C.steth, block: 14_500_000, other: 15_000_000 },
  { kind: 'later_block', chain: 'ethereum', ...C.zksync, block: 18_500_000, other: 20_000_000 },
  { kind: 'later_block', chain: 'polygon', ...C.wpol, block: 40_000_000, other: 50_000_000 },
  { kind: 'later_block', chain: 'polygon', address: EOA.c, block: 55_000_000, other: 65_000_000 },
  { kind: 'later_block', chain: 'polygon', ...C.wpol, block: 70_000_000, other: 75_000_000 },
  { kind: 'later_block', chain: 'arbitrum', ...C.arbWeth, block: 100_000_000, other: 150_000_000 },
  { kind: 'later_block', chain: 'arbitrum', address: EOA.e, block: 200_000_000, other: 250_000_000 },
  { kind: 'later_block', chain: 'arbitrum', ...C.arbWeth, block: 300_000_000, other: 350_000_000 },
  // unit: the right amount, in the wrong unit
  { kind: 'unit', chain: 'ethereum', ...C.deposit, block: 20_000_000 },
  { kind: 'unit', chain: 'ethereum', ...C.basePortal, block: 21_500_000 },
  { kind: 'unit', chain: 'ethereum', ...C.polyPredicate, block: 17_500_000 },
  { kind: 'unit', chain: 'ethereum', ...C.ef, block: 16_500_000 },
  { kind: 'unit', chain: 'ethereum', address: EOA.a, block: 22_431_084 },
  { kind: 'unit', chain: 'polygon', ...C.wpol, block: 30_000_000 },
  { kind: 'unit', chain: 'polygon', address: EOA.c, block: 45_000_000 },
  { kind: 'unit', chain: 'polygon', ...C.wpol, block: 60_000_000 },
  { kind: 'unit', chain: 'arbitrum', ...C.arbWeth, block: 70_000_000 },
  { kind: 'unit', chain: 'arbitrum', address: EOA.e, block: 120_000_000 },
  // chain: the same address and block number, read on Ethereum instead
  { kind: 'chain', chain: 'polygon', address: EOA.c, block: 20_000_000 },
  { kind: 'chain', chain: 'polygon', address: EOA.c, block: 22_500_000 },
  { kind: 'chain', chain: 'polygon', address: EOA.a, block: 21_000_000 },
  { kind: 'chain', chain: 'polygon', address: EOA.b, block: 23_000_000 },
  { kind: 'chain', chain: 'polygon', address: EOA.f, block: 19_000_000 },
  { kind: 'chain', chain: 'polygon', address: EOA.d, block: 18_000_000 },
  // before_deploy: 0 before the contract existed
  { kind: 'before_deploy', chain: 'ethereum', ...C.deposit, block: 10_900_000, other: 11_500_000 },
  { kind: 'before_deploy', chain: 'ethereum', ...C.weth, block: 4_600_000, other: 5_000_000 },
  { kind: 'before_deploy', chain: 'ethereum', ...C.arbBridge, block: 12_000_000, other: 13_500_000 },
  { kind: 'before_deploy', chain: 'ethereum', ...C.basePortal, block: 17_000_000, other: 18_000_000 },
  { kind: 'before_deploy', chain: 'ethereum', ...C.zksync, block: 16_000_000, other: 17_500_000 },
  { kind: 'before_deploy', chain: 'ethereum', ...C.steth, block: 11_000_000, other: 12_000_000 },
  // nonce: transactions sent by the block
  { kind: 'nonce', chain: 'ethereum', address: EOA.a, block: 17_034_870, other: 17_500_000 },
  { kind: 'nonce', chain: 'ethereum', address: EOA.a, block: 21_000_000, other: 21_300_000 },
  { kind: 'nonce', chain: 'ethereum', address: EOA.b, block: 18_000_000, other: 18_400_000 },
  { kind: 'nonce', chain: 'ethereum', address: EOA.c, block: 19_000_000, other: 19_500_000 },
  { kind: 'nonce', chain: 'ethereum', address: EOA.d, block: 16_000_000, other: 16_600_000 },
  { kind: 'nonce', chain: 'ethereum', address: EOA.f, block: 20_500_000, other: 20_900_000 },
  { kind: 'nonce', chain: 'polygon', address: EOA.c, block: 50_000_000, other: 52_000_000 },
  { kind: 'nonce', chain: 'polygon', address: EOA.c, block: 65_000_000, other: 67_000_000 },
  { kind: 'nonce', chain: 'arbitrum', address: EOA.e, block: 150_000_000, other: 160_000_000 },
  { kind: 'nonce', chain: 'arbitrum', address: EOA.e, block: 250_000_000, other: 260_000_000 },
];

// ------------------------------------------------------------------ reads

interface Read { wei: bigint; nonce: number; agreed_by: string }
async function agreed(chain: TruthChain, address: string, block: number): Promise<Read> {
  const a = await balanceAt(parseBalanceQuery({ chain, address, block: String(block) }));
  return { wei: BigInt(a.balance_wei), nonce: a.tx_count, agreed_by: a.agreed_by.join(' and ') };
}

async function check(chain: TruthChain, address: string, block: number, skip: string): Promise<{ by: string; wei: bigint; nonce: number } | null> {
  for (const url of CHECKS[chain]) {
    if (skip.includes(new URL(url).host)) continue; // a provider the truth already came from is no check
    const client = createPublicClient({ chain: VIEM[chain], transport: http(url, { timeout: 12_000, retryCount: 1 }) });
    try {
      const [wei, nonce] = await Promise.all([
        client.getBalance({ address: getAddress(address), blockNumber: BigInt(block) }),
        client.getTransactionCount({ address: getAddress(address), blockNumber: BigInt(block) }),
      ]);
      return { by: new URL(url).host, wei, nonce };
    } catch {
      // the next check endpoint
    }
  }
  return null;
}

// ------------------------------------------------------------------ text

const gwei = (wei: bigint) => formatUnits(wei, 9);
const native = (wei: bigint) => formatUnits(wei, 18);
const blk = (n: number) => n.toLocaleString('en-US');
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

const BAL_SCEN = [
  'An auditor reconciling a treasury report needs the native balance of {who} ({addr}) on {chain} at block {block}.',
  'A tax-lot calculation uses the {chain} holdings of {who} ({addr}) as of block {block}.',
  'A bridge-solvency dashboard is back-filling {who} ({addr}) on {chain}, starting at block {block}.',
  'A research note on capital flows looks at {who} ({addr}) on {chain} at block {block}.',
  'An incident review compares {who} ({addr}) on {chain} before and after block {block}.',
  'A proof-of-reserves sample includes {who} ({addr}) on {chain} at block {block}.',
  'A court-ordered asset statement lists what {who} ({addr}) held on {chain} at block {block}.',
  'A regression test for our block indexer replays {chain} block {block} for {who} ({addr}).',
  'A historical chart of {who} ({addr}) on {chain} is missing its point at block {block}.',
  'A due-diligence memo on a protocol checks {who} ({addr}) on {chain} at block {block}.',
  'A blockchain course exercise asks students about {who} ({addr}) on {chain} at block {block}.',
  'A quarter-end close that cut off at {chain} block {block} includes {who} ({addr}).',
  'A risk analyst rebuilding an old exposure report needs {who} ({addr}) on {chain} at block {block}.',
  'A journalist fact-checking a thread about {who} ({addr}) wants the {chain} figure at block {block}.',
] as const;
const BAL_ASK = [
  'What was its native-coin balance at that block, in gwei?',
  'How much {coin} did the address hold at the end of that block? Give the figure in gwei.',
  'Report the balance at exactly that block, in gwei.',
  'What would eth_getBalance have returned for it at that block, expressed in gwei?',
  'State its {coin} balance as of that block, in gwei and in {coin}.',
  'Give the address\'s balance at that block height, converted to gwei.',
] as const;
const NONCE_SCEN = [
  'A compliance analyst tracing withdrawals from {addr} on {chain} needs its activity up to block {block}.',
  'A wallet-forensics report counts what {addr} had sent on {chain} by block {block}.',
  'A flow study samples the busy sender {addr} on {chain} at block {block}.',
  'A replay test for a nonce tracker checks {addr} on {chain} at block {block}.',
  'An operations review of {addr} on {chain} looks back to block {block}.',
  'A gas-spend estimate for {addr} on {chain} depends on its sending history up to block {block}.',
  'A data-warehouse migration verifies the nonce column for {addr} on {chain} at block {block}.',
  'An academic paper on hot-wallet behaviour uses {addr} on {chain} at block {block} as one data point.',
] as const;
const NONCE_ASK = [
  'What was its nonce (transactions sent) at that block?',
  'How many transactions had the address sent by the end of that block?',
  'Give its transaction count, as eth_getTransactionCount returns it at that block.',
  'Report the number of transactions sent from the address as of that block.',
] as const;

function pairs(nScen: number, nAsk: number): Array<[number, number]> {
  const all: Array<[number, number]> = [];
  for (let i = 0; i < nScen; i++) for (let j = 0; j < nAsk; j++) all.push([i, j]);
  return byHash(all, (x) => String(x));
}

// ------------------------------------------------------------------ build

interface Case extends Plan { truth: Read; wrong?: Read; checked: { by: string; agrees: boolean } | null }
const cases: Case[] = [];
const dropped: unknown[] = [];
for (const p of PLANS) {
  try {
    const truth = await agreed(p.chain, p.address, p.block);
    let wrong: Read | undefined;
    if (p.kind === 'chain') wrong = await agreed('ethereum', p.address, p.block);
    else if (p.other !== undefined) wrong = await agreed(p.chain, p.address, p.other);
    const c = await check(p.chain, p.address, p.block, truth.agreed_by);
    const checked = c ? { by: c.by, agrees: c.wei === truth.wei && c.nonce === truth.nonce } : null;
    if (checked && !checked.agrees) { dropped.push({ ...p, why: `check ${c!.by} disagrees` }); continue; }
    if (p.kind === 'before_deploy' && (truth.wei !== 0n || truth.nonce !== 0)) { dropped.push({ ...p, why: 'not empty at the block' }); continue; }
    if (p.kind === 'nonce' && (wrong === undefined || wrong.nonce === truth.nonce)) { dropped.push({ ...p, why: 'nonce did not change' }); continue; }
    if (p.kind !== 'nonce' && p.kind !== 'unit' && (wrong === undefined || wrong.wei === truth.wei)) { dropped.push({ ...p, why: 'balance did not change' }); continue; }
    if (p.kind === 'unit' && truth.wei === 0n) { dropped.push({ ...p, why: 'zero balance' }); continue; }
    cases.push({ ...p, truth, ...(wrong ? { wrong } : {}), checked });
  } catch (err) {
    dropped.push({ ...p, why: (err as Error).message.slice(0, 200) });
  }
}

const balPairs = pairs(BAL_SCEN.length, BAL_ASK.length);
const noncePairs = pairs(NONCE_SCEN.length, NONCE_ASK.length);
let bi = 0, ni = 0;
const counts: Record<string, number> = {};
const manifest: unknown[] = [];
for (const c of byHash(cases, (x) => `${x.kind}|${x.chain}|${x.address}|${x.block}`)) {
  const coin = COIN[c.chain], chainL = LABEL[c.chain];
  const who = c.name ?? 'the address';
  const fill = (s: string) => s.replaceAll('{who}', who).replaceAll('{addr}', c.address).replaceAll('{chain}', chainL)
    .replaceAll('{block}', blk(c.block)).replaceAll('{coin}', coin);
  let prompt: string;
  if (c.kind === 'nonce') {
    const [s, q] = noncePairs[ni++ % noncePairs.length]!;
    prompt = `${fill(NONCE_SCEN[s]!)} ${fill(NONCE_ASK[q]!)}`;
  } else {
    const [s, q] = balPairs[bi++ % balPairs.length]!;
    prompt = `${fill(BAL_SCEN[s]!)} ${fill(BAL_ASK[q]!)}`;
  }

  const t = c.truth, w = c.wrong;
  const url = `${EXPLORER[c.chain]}/address/${c.address}`;
  const agreedBy = `two archive nodes run by different providers (${t.agreed_by}) agree exactly${c.checked ? `, and ${c.checked.by} returned the same` : ''}`;
  let truth: string, chosen: string, rejected: string;
  if (c.kind === 'nonce') {
    truth = `${t.nonce} transactions sent (nonce ${t.nonce}) by ${c.address} by the end of ${chainL} block ${blk(c.block)}, read with eth_getTransactionCount at that block; ${agreedBy}. Its native balance there was ${gwei(t.wei)} gwei. ${url}`;
    chosen = `Nonce ${t.nonce}: the address had sent ${t.nonce} transactions by the end of ${chainL} block ${blk(c.block)}.`;
    rejected = `The address had sent ${w!.nonce} transactions by block ${blk(c.block)} on ${chainL}.`;
  } else {
    truth = `${gwei(t.wei)} gwei = ${native(t.wei)} ${COIN_LONG[c.chain]}: the native balance of ${c.address} at the end of ${chainL} block ${blk(c.block)}, read with eth_getBalance at that block; ${agreedBy}. In wei: ${t.wei}.${c.kind === 'before_deploy' ? ' The contract was not yet deployed at that block, so the address held nothing and had sent nothing.' : ''} ${url}`;
    chosen = `${gwei(t.wei)} gwei (${native(t.wei)} ${coin}) at the end of ${chainL} block ${blk(c.block)}.`;
    switch (c.kind) {
      case 'later_block':
      case 'before_deploy':
        rejected = `${gwei(w!.wei)} gwei (${native(w!.wei)} ${coin}) at block ${blk(c.block)} on ${chainL}.`;
        break;
      case 'unit': {
        // Alternate the slip: the coin figure labelled gwei, or the wei figure labelled gwei.
        const useWei = h(`${c.chain}|${c.address}|${c.block}`).charCodeAt(0) % 2 === 0;
        rejected = useWei
          ? `${t.wei} gwei at the end of ${chainL} block ${blk(c.block)}.`
          : `${native(t.wei)} gwei at the end of ${chainL} block ${blk(c.block)}.`;
        break;
      }
      case 'chain':
        rejected = `${gwei(w!.wei)} gwei (${native(w!.wei)} ${coin}) at block ${blk(c.block)}.`;
        break;
    }
  }
  process.stdout.write(`${JSON.stringify({
    prompt, truth, chosen, rejected, label_kind: 'preference_pair', intent_id: 'ONCHAIN_METRIC_VERIFY_GENERAL',
    provenance: { source_kind: 'blockchain_archive_node', source_url: url },
  })}\n`);
  counts[`${c.kind}/${c.chain}`] = (counts[`${c.kind}/${c.chain}`] ?? 0) + 1;
  manifest.push({ kind: c.kind, chain: c.chain, address: short(c.address), block: c.block, wei: String(t.wei), nonce: t.nonce, other: c.other, wrong_wei: w ? String(w.wei) : null, wrong_nonce: w?.nonce ?? null, agreed_by: t.agreed_by, check: c.checked });
}
console.error(JSON.stringify(counts));
console.error(JSON.stringify({ dropped }));
console.error(JSON.stringify(manifest));
