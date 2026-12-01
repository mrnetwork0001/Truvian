/**
 * #46 Institutional Staking Allocation Intelligence.
 *
 * Measures staking options on Ethereum, Solana, Cosmos Hub and Polygon from
 * primary public sources (chain RPCs and the protocols' own APIs, each URL
 * recorded with the value it returned), scores them (src/staking/allocate.ts),
 * then buys specialist intelligence through Telegraph:
 *   - CRYPTO_YIELD_RATE_GENERAL from competing yield specialists for stETH,
 *     rETH and mSOL, judged against the protocol's own published rate;
 *   - NEWS_SEARCH_GENERAL per network (routed and pinned) on protocol changes,
 *     read by Hunyuan into structured changes (copied from the text, never
 *     from the model's own knowledge), which move scores by fixed rules.
 * The baseline and the informed assessment are both kept, with every change
 * traced to the Telegraph receipt that caused it.
 *
 * Usage: npx tsx src/scripts/staking-allocate.ts [--no-telegraph] [--tg-max 0.20]
 * Writes staking/runs/allocate-<time>.json (signed).
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAbi } from 'viem';
import { signAnyMemo } from '../shield/memo.js';
import { chat, firstJson, llmConfig, newUse } from '../shield/commerce/llm.js';
import { HEAD, finality, inclusionGlobal } from '../staking/beacon.js';
import { blocksLite, elHeadNumber } from '../staking/exec.js';
import { elClient } from '../staking/lido.js';
import { callLog, fetchJson } from '../staking/net.js';
import {
  adjustmentsFromChanges, allocate, bech32Encode, nakamoto, relGap, scoreOption, POLICY, WEIGHTS,
  type Adjustment, type ProtocolChange, type StakingOption,
} from '../staking/allocate.js';
import { RUNS_DIR, TgLedger, type Purchase } from '../staking/tg.js';

const flag = (n: string) => process.argv.includes(`--${n}`);
const arg = (n: string, d?: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : d; };
const NO_TG = flag('no-telegraph');
const TG_MAX = Number(arg('tg-max', '0.20'));
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const startedAt = new Date().toISOString();
const facts: Array<{ fact: string; value: unknown; source: string; at: string }> = [];
const cite = <T>(fact: string, value: T, source: string): T => { facts.push({ fact, value, source, at: new Date().toISOString() }); return value; };
const DAY = 86400;

async function get<T = any>(url: string): Promise<T> { return (await fetchJson<T>(url, { timeoutMs: 60_000 })).body; }
async function solana<T = any>(method: string, params: unknown[] = []): Promise<T> {
  const r = await fetchJson<any>('https://api.mainnet-beta.solana.com', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method, params }, timeoutMs: 90_000 });
  if (r.body.error) throw new Error(`solana ${method}: ${JSON.stringify(r.body.error)}`);
  return r.body.result as T;
}

// ---------------------------------------------------------------- Ethereum
async function ethereum() {
  const fin = await finality();
  const epoch = Math.floor(fin.headSlot / 32) - 1;
  const inc = await inclusionGlobal(epoch);
  const activeEth = cite('ethereum.activeStakeEth', inc ? inc.activeGwei / 1e9 : null, `${HEAD}/lighthouse/validator_inclusion/${epoch}/global`);
  const participation = cite('ethereum.previousEpochTargetParticipation', inc ? inc.prevTargetGwei / inc.activeGwei : null, `${HEAD}/lighthouse/validator_inclusion/${epoch}/global`);
  // exit queue: the latest exit epoch any exiting validator holds
  const exiting = await get<any>(`${HEAD}/eth/v1/beacon/states/head/validators?status=active_exiting`);
  const maxExit = Math.max(epoch, ...exiting.data.map((v: any) => Number(v.validator.exit_epoch)));
  cite('ethereum.exitingValidators', exiting.data.length, `${HEAD}/eth/v1/beacon/states/head/validators?status=active_exiting`);
  const exitQueueDays = cite('ethereum.exitQueueDays', ((maxExit - epoch) * 384) / DAY, 'latest exit_epoch among active_exiting validators minus the head epoch, 6.4 min an epoch');
  const pending = await get<any>(`${HEAD}/eth/v1/beacon/states/head/pending_deposits`);
  cite('ethereum.entryQueueEth', pending.data.reduce((s: number, d: any) => s + Number(d.amount), 0) / 1e9, `${HEAD}/eth/v1/beacon/states/head/pending_deposits`);
  // withdrawal sweep speed: the first withdrawal's validator index one day apart, and the registry length
  const elHead = await elHeadNumber();
  const [b1] = await blocksLite(elHead - 64, elHead - 64);
  const [b0] = await blocksLite(elHead - 64 - 7200, elHead - 64 - 7200);
  let lo = 2_000_000, hi = 4_000_000;
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); const r = await fetchJson<any>(`${HEAD}/eth/v1/beacon/states/head/validators/${mid}`, { okStatuses: [404, 400] }); if (r.status === 200) lo = mid; else hi = mid; }
  const registry = cite('ethereum.validatorRegistryLength', hi, `${HEAD}/eth/v1/beacon/states/head/validators/{index} (binary search for the last index)`);
  const i0 = b0?.withdrawals[0]?.validatorIndex, i1 = b1?.withdrawals[0]?.validatorIndex;
  const advance = i0 !== undefined && i1 !== undefined ? (i1 - i0 + registry) % registry : null;
  const sweepDays = cite('ethereum.withdrawalSweepCycleDays', advance ? registry / advance : null, `eth_getBlockByNumber ${elHead - 64 - 7200} and ${elHead - 64}: first withdrawal's validatorIndex ${i0} -> ${i1} in 7,200 blocks`);
  const nativeExitDays = exitQueueDays + (256 * 384) / DAY + (sweepDays ?? 0) / 2;
  // Lido
  const lidoSma = await get<any>('https://eth-api.lido.fi/v1/protocol/steth/apr/sma');
  const lidoApr = cite('lido.stethAprSma7d', Number(lidoSma.data.smaApr) / 100, 'https://eth-api.lido.fi/v1/protocol/steth/apr/sma');
  const wq = await get<any>('https://wq-api.lido.fi/v2/request-time/calculate');
  const wqDays = cite('lido.withdrawalQueueDays', Number(wq.requestInfo.finalizationIn) / 1000 / DAY, 'https://wq-api.lido.fi/v2/request-time/calculate');
  const stethSupply = await elClient.readContract({ address: '0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84', abi: parseAbi(['function totalSupply() view returns (uint256)']), functionName: 'totalSupply' });
  const lidoShare = cite('lido.shareOfActiveStake', activeEth ? Number(stethSupply) / 1e18 / activeEth : null, 'stETH totalSupply() on 0xae7a…fE84 over the active stake');
  // Rocket Pool
  const rp = await get<any>('https://api.rocketpool.net/api/mainnet/apr');
  const rpApr = cite('rocketpool.rethApr', Number(rp.yearlyAPR) / 100, 'https://api.rocketpool.net/api/mainnet/apr');
  const coll = await elClient.readContract({ address: '0xae78736Cd615f374D3085123A210448E74Fc6393', abi: parseAbi(['function getTotalCollateral() view returns (uint256)']), functionName: 'getTotalCollateral' });
  const rethInstantEth = cite('rocketpool.rethInstantBurnEth', Number(coll) / 1e18, 'rETH getTotalCollateral() on 0xae78…6393 (ETH redeemable at once)');
  // P2P.org's measured performance from the latest #45 run
  const assure = latestRun('assure-');
  const perf = assure ? assure.attestations.set.effectiveness / assure.attestations.baseline.effectiveness : null;
  if (assure) cite('p2p.ethereum.effectivenessVsNetwork', perf, `staking/runs/${assure.__file} (#45): ${assure.attestations.set.effectiveness} vs sample ${assure.attestations.baseline.effectiveness}`);
  return { activeEth, participation, nativeExitDays, lidoApr, wqDays, lidoShare, rpApr, rethInstantEth, perf };
}

function latestRun(prefix: string): any | null {
  if (!existsSync(RUNS_DIR)) return null;
  const f = readdirSync(RUNS_DIR).filter((x) => x.startsWith(prefix) && x.endsWith('.json')).sort().pop();
  if (!f) return null;
  const j = JSON.parse(readFileSync(join(RUNS_DIR, f), 'utf8')).record;
  return { ...j, __file: f };
}

// ---------------------------------------------------------------- Solana
const P2P_SOL_IDENTITIES = [
  'GnC339vkyXRm1jRX69dt9mapPPu2LbzXfSDoxc91qta6', 'DWvDTSh3qfn88UoQTEKRV2JnLt5jtJAVoiCo3ivtMwXP', 'FopTvQaGp6K5FadWKZtsLJmrX7gnNGFS2fQ7rv5KHyE1',
  'G1bLKfyNm7zsmmYEL9dyxBvMtxpFcwy2s84bHDj2ZFUY', '2Df1aLCRYi3J1X24GXmASL4hjrZLHnvEF32KFWGJfR9E', '8NpDWRcKHkBjn8mbHMYgDm2Z2DRvXXuDiSScPsGSdSgr', '8ZQg3K1V1Z2BVJkjmnxpi43WKhjPGXphzu5QmBkJibSP',
];
async function solanaFacts() {
  const va = await solana<any>('getVoteAccounts');
  const all = [...va.current, ...va.delinquent];
  const stakes = all.map((v: any) => Number(v.activatedStake));
  const total = stakes.reduce((a: number, b: number) => a + b, 0);
  const delinquentShare = cite('solana.delinquentStakeShare', va.delinquent.reduce((s: number, v: any) => s + Number(v.activatedStake), 0) / total, 'getVoteAccounts (api.mainnet-beta.solana.com)');
  const nak = cite('solana.nakamotoByVoteAccount', nakamoto(stakes), 'getVoteAccounts: fewest vote accounts over 1/3 of active stake');
  const supply = await solana<any>('getSupply', [{ excludeNonCirculatingAccountsList: true }]);
  const stakedFraction = cite('solana.stakedFractionOfSupply', total / Number(supply.value.total), 'getVoteAccounts activatedStake over getSupply total');
  const infl = await solana<any>('getInflationRate');
  const inflation = cite('solana.inflationValidator', Number(infl.validator), 'getInflationRate');
  const p2p = all.filter((v: any) => P2P_SOL_IDENTITIES.includes(v.nodePubkey));
  cite('p2p.solana.voteAccounts', p2p.map((v: any) => ({ vote: v.votePubkey, identity: v.nodePubkey, stakeSol: Number(v.activatedStake) / 1e9, commission: v.commission, delinquent: va.delinquent.includes(v) })), 'getVoteAccounts filtered to identities whose on-chain validator-info names P2P.org and links p2p.org (Config program, read 2026-12-01)');
  const p2pStake = p2p.reduce((s: number, v: any) => s + Number(v.activatedStake), 0);
  const p2pShare = cite('p2p.solana.stakeShare', p2pStake / total, 'getVoteAccounts');
  const main = [...p2p].sort((a: any, b: any) => Number(b.activatedStake) - Number(a.activatedStake))[0];
  const commission = cite('p2p.solana.commissionLargest', main ? Number(main.commission) / 100 : null, 'getVoteAccounts');
  // vote credits in the last completed epoch, stake-weighted cluster median vs P2P's largest
  const epochNow = (await solana<any>('getEpochInfo')).epoch as number;
  // epochCredits on this RPC grow with stake (1 Dec 2026: credits per epoch were proportional to activated stake),
  // so credits are compared per SOL staked: P2P's vote accounts together vs the cluster's median account
  const credits = (v: any) => { const e = (v.epochCredits as number[][]).find((x) => x[0] === epochNow - 1); return e ? e[1]! - e[2]! : 0; };
  const perSol = all.filter((v: any) => Number(v.activatedStake) > 0).map((v: any) => credits(v) / (Number(v.activatedStake) / 1e9)).sort((a: number, b: number) => a - b);
  const median = perSol[Math.floor(perSol.length / 2)]!;
  const p2pPerSol = p2p.reduce((s: number, v: any) => s + credits(v), 0) / Math.max(1, p2pStake / 1e9);
  const creditRatio = cite('p2p.solana.voteCreditsPerSolVsMedian', median ? p2pPerSol / median : null, `getVoteAccounts epochCredits for epoch ${epochNow - 1}, per SOL staked: P2P vote accounts ${p2pPerSol.toFixed(0)} vs cluster median ${median.toFixed(0)}`);
  const bp = await solana<any>('getBlockProduction');
  const byId = bp.value.byIdentity as Record<string, [number, number]>;
  let L = 0, P = 0, pl = 0, pp = 0;
  for (const [id, [l, p]] of Object.entries(byId)) { L += l; P += p; if (P2P_SOL_IDENTITIES.includes(id)) { pl += l; pp += p; } }
  cite('solana.skipRate', 1 - P / L, `getBlockProduction slots ${bp.value.range.firstSlot}-${bp.value.range.lastSlot}`);
  cite('p2p.solana.skipRate', pl ? 1 - pp / pl : null, `getBlockProduction: ${pp} of ${pl} leader slots produced`);
  const epochInfo = await solana<any>('getEpochInfo');
  const perf = await solana<any[]>('getRecentPerformanceSamples', [30]);
  const slotSec = perf.reduce((s, x) => s + x.samplePeriodSecs, 0) / perf.reduce((s, x) => s + x.numSlots, 0);
  const epochDays = cite('solana.epochDays', (epochInfo.slotsInEpoch * slotSec) / DAY, `getEpochInfo slotsInEpoch ${epochInfo.slotsInEpoch} x ${slotSec.toFixed(4)} s a slot (getRecentPerformanceSamples)`);
  const remainingDays = ((epochInfo.slotsInEpoch - epochInfo.slotIndex) * slotSec) / DAY;
  const nativeApr = commission === null ? null : (inflation / stakedFraction) * (1 - commission) * Math.min(1, creditRatio ?? 1);
  cite('p2p.solana.inflationAprEstimate', nativeApr, 'validator inflation / staked fraction x (1 - commission) x min(1, vote-credit ratio); excludes MEV tips and block fees');
  const msol = await get<any>('https://api.marinade.finance/msol/apy/30d');
  const msolApy = cite('marinade.msolApy30d', Number(msol.value), 'https://api.marinade.finance/msol/apy/30d');
  return { nak, stakedFraction, inflation, p2pShare, nativeApr, creditRatio, epochDays, remainingDays, msolApy, delinquentShare };
}

// ---------------------------------------------------------------- Cosmos Hub
const LCD = 'https://cosmos-rest.publicnode.com';
async function cosmosFacts() {
  const params = await get<any>(`${LCD}/cosmos/staking/v1beta1/params`);
  const unbondDays = cite('cosmos.unbondingDays', Number(String(params.params.unbonding_time).replace('s', '')) / DAY, `${LCD}/cosmos/staking/v1beta1/params`);
  const inflation = cite('cosmos.inflation', Number((await get<any>(`${LCD}/cosmos/mint/v1beta1/inflation`)).inflation), `${LCD}/cosmos/mint/v1beta1/inflation`);
  const pool = (await get<any>(`${LCD}/cosmos/staking/v1beta1/pool`)).pool;
  const supply = Number((await get<any>(`${LCD}/cosmos/bank/v1beta1/supply/by_denom?denom=uatom`)).amount.amount);
  const bondedRatio = cite('cosmos.bondedRatio', Number(pool.bonded_tokens) / supply, `${LCD}/cosmos/staking/v1beta1/pool over /cosmos/bank/v1beta1/supply/by_denom?denom=uatom`);
  const tax = cite('cosmos.communityTax', Number((await get<any>(`${LCD}/cosmos/distribution/v1beta1/params`)).params.community_tax), `${LCD}/cosmos/distribution/v1beta1/params`);
  const vals = (await get<any>(`${LCD}/cosmos/staking/v1beta1/validators?status=BOND_STATUS_BONDED&pagination.limit=300`)).validators as any[];
  const nak = cite('cosmos.nakamoto', nakamoto(vals.map((v) => Number(v.tokens))), `${LCD}/cosmos/staking/v1beta1/validators (bonded)`);
  const p2p = vals.find((v) => /^p2p\.org/i.test(v.description.moniker));
  const totalBonded = vals.reduce((s, v) => s + Number(v.tokens), 0);
  const commission = cite('p2p.cosmos.commission', p2p ? Number(p2p.commission.commission_rates.rate) : null, `${LCD}/cosmos/staking/v1beta1/validators: ${p2p?.operator_address} "${p2p?.description.moniker}"`);
  const share = cite('p2p.cosmos.stakeShare', p2p ? Number(p2p.tokens) / totalBonded : null, 'bonded validators');
  let uptime: number | null = null;
  if (p2p) {
    const key = Buffer.from(p2p.consensus_pubkey.key, 'base64');
    const valcons = bech32Encode('cosmosvalcons', createHash('sha256').update(key).digest().subarray(0, 20));
    const si = (await get<any>(`${LCD}/cosmos/slashing/v1beta1/signing_infos/${valcons}`)).val_signing_info;
    const window = Number((await get<any>(`${LCD}/cosmos/slashing/v1beta1/params`)).params.signed_blocks_window);
    uptime = cite('p2p.cosmos.signedShareOfWindow', 1 - Number(si.missed_blocks_counter) / window, `${LCD}/cosmos/slashing/v1beta1/signing_infos/${valcons}: ${si.missed_blocks_counter} missed of the ${window}-block window; jailed ${p2p.jailed}`);
  }
  const apr = commission === null ? null : cite('p2p.cosmos.aprEstimate', (inflation * (1 - tax)) / bondedRatio * (1 - commission), 'inflation x (1 - community tax) / bonded ratio x (1 - P2P commission)');
  return { unbondDays, inflation, nak, share, apr, uptime };
}

// ---------------------------------------------------------------- Polygon PoS (staking on Ethereum)
async function polygonFacts() {
  const SM = '0x5e3Ef299fDDf15eAa0432E6e66473ace8c13D908', RC = '0x86E4Dc95c7FBdBf52e33D563BbDB00823894C287';
  const smAbi = parseAbi(['function withdrawalDelay() view returns (uint256)', 'function CHECKPOINT_REWARD() view returns (uint256)', 'function checkPointBlockInterval() view returns (uint256)', 'function currentValidatorSetTotalStake() view returns (uint256)']);
  const rcAbi = parseAbi(['function currentHeaderBlock() view returns (uint256)', 'function headerBlocks(uint256) view returns (bytes32 root, uint256 start, uint256 end, uint256 createdAt, address proposer)']);
  const [delay, ckpReward, interval, totalStake] = await Promise.all([
    elClient.readContract({ address: SM, abi: smAbi, functionName: 'withdrawalDelay' }), elClient.readContract({ address: SM, abi: smAbi, functionName: 'CHECKPOINT_REWARD' }),
    elClient.readContract({ address: SM, abi: smAbi, functionName: 'checkPointBlockInterval' }), elClient.readContract({ address: SM, abi: smAbi, functionName: 'currentValidatorSetTotalStake' }),
  ]);
  const h1 = await elClient.readContract({ address: RC, abi: rcAbi, functionName: 'currentHeaderBlock' });
  const last = h1 - 10000n;
  const back = last - 10000n * 200n;
  const [hb1, hb0] = await Promise.all([elClient.readContract({ address: RC, abi: rcAbi, functionName: 'headerBlocks', args: [last] }), elClient.readContract({ address: RC, abi: rcAbi, functionName: 'headerBlocks', args: [back] })]);
  const secs = Number(hb1[3] - hb0[3]);
  const borBlocks = Number(hb1[2] - hb0[2]);
  const ckptSec = cite('polygon.checkpointIntervalSeconds', secs / 200, `RootChain 0x86E4…C287 headerBlocks(${back}) and (${last}): 200 checkpoints in ${secs} s`);
  const yearlyReward = (Number(ckpReward) / 1e18) * (borBlocks / Number(interval)) * ((365.25 * DAY) / secs);
  const stakeTotal = Number(totalStake) / 1e18;
  const formulaApr = cite('polygon.stakingAprCheckpointFormula', yearlyReward / stakeTotal, `CHECKPOINT_REWARD ${Number(ckpReward) / 1e18} POL x (Bor blocks ${borBlocks} / checkPointBlockInterval ${interval}) annualised over ${secs} s, over currentValidatorSetTotalStake ${stakeTotal.toFixed(0)} POL (StakeManager 0x5e3E…D908); assumes full signing`);
  const polSupply = Number(await elClient.readContract({ address: '0x455e53CBB86018Ac2B8092FdCd39d8444aFFC3F6', abi: parseAbi(['function totalSupply() view returns (uint256)']), functionName: 'totalSupply' })) / 1e18;
  cite('polygon.polTotalSupply', polSupply, 'POL totalSupply() on 0x455e…C3F6');
  const grossApr = cite('polygon.stakingAprFromEmission', (0.01 * polSupply) / stakeTotal, '1% of POL supply a year to validators (docs.polygon.technology/pos/concepts/tokens/pol) over currentValidatorSetTotalStake; the checkpoint-formula figure is kept as a cross-check');
  cite('polygon.aprMethodsGap', formulaApr / grossApr - 1, 'checkpoint-formula estimate over emission-based estimate, minus 1');
  const unbondDays = cite('polygon.unbondingDays', (Number(delay) * ckptSec) / DAY, `withdrawalDelay() ${delay} checkpoints x the measured checkpoint interval`);
  const vals: any[] = [];
  for (let off = 0; off < 1000; off += 100) {
    const page = (await get<any>(`https://staking-api.polygon.technology/api/v2/validators?limit=100&offset=${off}`)).result as any[];
    vals.push(...page);
    if (page.length < 100) break;
  }
  const act = vals.filter((v) => v.status === 'active');
  const nak = cite('polygon.nakamoto', nakamoto(act.map((v) => Number(v.totalStaked))), 'https://staking-api.polygon.technology/api/v2/validators (active)');
  const p2p = act.find((v) => /p2p\.org/i.test(v.name));
  const share = cite('p2p.polygon.stakeShare', p2p ? Number(p2p.totalStaked) / act.reduce((s, v) => s + Number(v.totalStaked), 0) : null, `staking API validator ${p2p?.id} "${p2p?.name}"`);
  const uptimes = act.map((v) => Number(v.uptimePercent)).sort((a, b) => a - b);
  const medianUp = uptimes[Math.floor(uptimes.length / 2)]!;
  const perf = cite('p2p.polygon.uptimeVsMedian', p2p ? Number(p2p.uptimePercent) / medianUp : null, `staking API uptimePercent: P2P ${p2p?.uptimePercent} vs median ${medianUp}; commission ${p2p?.commissionPercent}%`);
  const apr = p2p ? grossApr * (1 - Number(p2p.commissionPercent) / 100) : null;
  return { unbondDays, nak, share, perf, apr, validators: act.length };
}

// ---------------------------------------------------------------- DEX liquidity (DefiLlama)
async function dexLiquidity(): Promise<Record<string, number>> {
  const pools = (await get<any>('https://yields.llama.fi/pools')).data as any[];
  const out: Record<string, number> = {};
  for (const tok of ['STETH', 'RETH', 'MSOL']) {
    const rows = pools.filter((p) => p.exposure === 'multi' && !/convex|aura|beefy|yearn|stake-dao/.test(p.project) && String(p.symbol).toUpperCase().split(/[-/ ]/).some((s: string) => s === tok || s === `W${tok}`));
    out[tok] = cite(`defillama.dexLiquidityUsd.${tok}`, rows.reduce((s, p) => s + Number(p.tvlUsd), 0), `https://yields.llama.fi/pools: ${rows.length} DEX pools listing ${tok} or W${tok} (wrapper vaults excluded)`);
  }
  return out;
}

// ---------------------------------------------------------------- run
const [eth, sol, atom, pol, dex] = [await ethereum(), await solanaFacts(), await cosmosFacts(), await polygonFacts(), await dexLiquidity()];
log('facts read:', facts.length);
const options: StakingOption[] = [
  { id: 'eth-native', network: 'ethereum', label: 'ETH, native validator run by P2P.org', apr: eth.lidoApr / 0.9, aprSource: 'Lido stETH 7-day SMA grossed up for Lido\'s 10% fee: the network\'s consensus + execution rate before any operator fee', inflation: null, exitDays: eth.nativeExitDays, exitSource: 'beacon exit queue + 256-epoch withdrawability delay + half a withdrawal sweep', dexLiquidityUsd: null, nakamoto: null, stakeShare: null, performanceRatio: eth.perf, performanceNote: 'P2P.org Lido set attestation effectiveness vs a random network sample (#45)' },
  { id: 'eth-steth', network: 'ethereum', label: 'ETH via Lido stETH', apr: eth.lidoApr, aprSource: 'eth-api.lido.fi 7-day SMA', inflation: null, exitDays: eth.wqDays, exitSource: 'Lido withdrawal queue estimate (wq-api.lido.fi)', dexLiquidityUsd: dex.STETH ?? null, nakamoto: null, stakeShare: eth.lidoShare, performanceRatio: null, performanceNote: 'protocol-wide; not measured' },
  { id: 'eth-reth', network: 'ethereum', label: 'ETH via Rocket Pool rETH', apr: eth.rpApr, aprSource: 'api.rocketpool.net', inflation: null, exitDays: eth.rethInstantEth >= 1000 ? 0 : eth.nativeExitDays, exitSource: `rETH burn against ${eth.rethInstantEth.toFixed(0)} ETH collateral (instant up to that)`, dexLiquidityUsd: dex.RETH ?? null, nakamoto: null, stakeShare: null, performanceRatio: null, performanceNote: 'not measured' },
  { id: 'sol-native', network: 'solana', label: 'SOL, native stake with P2P.org', apr: sol.nativeApr, aprSource: 'inflation / staked fraction x (1 - commission), no MEV', inflation: sol.inflation, exitDays: sol.epochDays, exitSource: 'deactivation takes effect at the next epoch boundary: at most one epoch', dexLiquidityUsd: null, nakamoto: sol.nak, stakeShare: sol.p2pShare, performanceRatio: sol.creditRatio, performanceNote: 'vote credits vs cluster median' },
  { id: 'sol-msol', network: 'solana', label: 'SOL via Marinade mSOL', apr: sol.msolApy, aprSource: 'api.marinade.finance 30-day APY', inflation: sol.inflation, exitDays: sol.epochDays, exitSource: 'delayed unstake: at most one epoch', dexLiquidityUsd: dex.MSOL ?? null, nakamoto: sol.nak, stakeShare: null, performanceRatio: null, performanceNote: 'not measured' },
  { id: 'atom-native', network: 'cosmos', label: 'ATOM, native stake with P2P.org', apr: atom.apr, aprSource: 'inflation x (1 - tax) / bonded ratio x (1 - commission)', inflation: atom.inflation, exitDays: atom.unbondDays, exitSource: 'unbonding_time', dexLiquidityUsd: null, nakamoto: atom.nak, stakeShare: atom.share, performanceRatio: atom.uptime, performanceNote: 'signed share of the slashing window' },
  { id: 'pol-native', network: 'polygon', label: 'POL, delegated to P2P.org on Polygon PoS', apr: pol.apr, aprSource: 'checkpoint rewards over total stake, net of P2P commission', inflation: cite('polygon.polEmission', 0.02, 'https://docs.polygon.technology/pos/concepts/tokens/pol (2% a year: 1% validators, 1% community treasury)'), exitDays: pol.unbondDays, exitSource: 'withdrawalDelay checkpoints x measured interval', dexLiquidityUsd: null, nakamoto: pol.nak, stakeShare: pol.share, performanceRatio: pol.perf, performanceNote: 'uptime vs median validator' },
];
const baseline = options.map((o) => scoreOption(o));
const baseAlloc = allocate(baseline);

// ---------------------------------------------------------------- Telegraph
const ledger = new TgLedger(TG_MAX);
const yieldChecks: any[] = [];
const changes: Array<ProtocolChange & { evidence: string[] }> = [];
const adjustments: Adjustment[] = [];
const cfg = llmConfig();
const use = cfg ? newUse(cfg) : null;
if (!NO_TG) {
  const yields: Array<{ option: string; params: Record<string, string>; primaryBps: number; pins: string[] }> = [
    { option: 'eth-steth', params: { project: 'lido', symbol: 'STETH', chain: 'Ethereum' }, primaryBps: eth.lidoApr * 10000, pins: ['200006', '170002'] },
    { option: 'eth-reth', params: { project: 'rocket-pool', symbol: 'RETH', chain: 'Ethereum' }, primaryBps: eth.rpApr * 10000, pins: ['170003'] },
    { option: 'sol-msol', params: { project: 'marinade', symbol: 'MSOL', chain: 'Solana' }, primaryBps: sol.msolApy * 10000, pins: ['200005'] },
  ];
  for (const y of yields) {
    const q = `Current supply APY of the ${y.params.project} ${y.params.symbol} pool on ${y.params.chain}, in basis points`;
    const asks = [await ledger.routed(`#46 yield ${y.option}`, 'CRYPTO_YIELD_RATE_GENERAL', y.params, q), ...(await Promise.all(y.pins.map((p) => ledger.pinned(`#46 yield ${y.option}`, p, 'CRYPTO_YIELD_RATE_GENERAL', y.params))))];
    for (const a of asks) {
      if (!a) continue;
      const v = Number(a.fields?.supply_apy);
      const gap = a.ok && Number.isFinite(v) ? relGap(v, y.primaryBps) : null;
      yieldChecks.push({ option: y.option, primaryBps: Math.round(y.primaryBps * 100) / 100, answeredBps: a.ok ? a.fields?.supply_apy ?? null : null, gap: gap === null ? null : Math.round(gap * 1000) / 1000, verdict: gap === null ? 'no answer' : gap <= 0.1 ? 'agrees (within 10%)' : 'disagrees', miner: a.minerName, minerId: a.minerId, mode: a.mode, receipt: a.receipt?.hash ?? null, signal: a.signal, costUsd: a.costUsd, error: a.error });
    }
    const answered = yieldChecks.filter((c) => c.option === y.option && c.gap !== null);
    const disagree = answered.filter((c) => c.gap > 0.25);
    if (answered.length >= 2 && disagree.length > answered.length / 2) {
      adjustments.push({ optionIds: [y.option], dimension: 'reward', delta: -0.05, reason: `${disagree.length} of ${answered.length} Telegraph yield specialists differ from the protocol's own rate by more than 25%: rate treated as uncertain`, evidence: disagree.map((c) => c.receipt ?? c.signal).filter(Boolean) });
    }
  }
  const news: Record<string, string> = {
    ethereum: 'Ethereum staking protocol changes upgrade validators 2026',
    solana: 'Solana staking inflation protocol change 2026',
    cosmos: 'Cosmos Hub ATOM staking inflation change 2026',
    polygon: 'Polygon POL staking emission inflation change 2026',
  };
  const byNet: Record<string, string[]> = { ethereum: ['eth-native', 'eth-steth', 'eth-reth'], solana: ['sol-native', 'sol-msol'], cosmos: ['atom-native'], polygon: ['pol-native'] };
  const newsLog: any[] = [];
  for (const [net, query] of Object.entries(news)) {
    const asks = [await ledger.routed(`#46 news ${net}`, 'NEWS_SEARCH_GENERAL', { query }, query), await ledger.pinned(`#46 news ${net}`, '7329', 'NEWS_SEARCH_GENERAL', { query })];
    const ok = asks.filter((a): a is Purchase => !!a && a.ok);
    newsLog.push(...asks.filter(Boolean).map((a) => ({ network: net, miner: a!.minerName, minerId: a!.minerId, mode: a!.mode, ok: a!.ok, brief: a!.fields?.brief ?? null, sources: a!.fields?.sources ?? null, receipt: a!.receipt?.hash ?? null, signal: a!.signal, costUsd: a!.costUsd, error: a!.error })));
    if (!ok.length || !use) continue;
    const text = ok.map((a, i) => `Answer ${i + 1} (miner ${a.minerName ?? a.minerId}, receipt ${a.receipt?.hash ?? 'n/a'}):\n${String(a.fields?.answer ?? a.fields?.brief ?? '').slice(0, 2500)}\nSources: ${Array.isArray(a.fields?.sources) ? (a.fields!.sources as unknown[]).slice(0, 8).join('; ') : 'none'}`).join('\n\n');
    try {
      const { text: raw } = await chat(
        `You extract protocol changes that affect staking on ${net} from news answers. Copy only what the text states; do not add anything from your own knowledge. If the text has no such change, return an empty list. Today is ${startedAt.slice(0, 10)}.
Answer JSON only: {"changes":[{"change":"<what changes>","status":"live|scheduled|proposed|rejected|unknown","date":"<date as stated, or null>","effect":"reward_down|reward_up|exit_slower|exit_faster|risk_up|risk_down|none","source":"<source name or URL from the text>","answer":<1-based answer number>}]}`,
        text, use, 900);
      const j = firstJson(raw) as { changes?: any[] };
      for (const c of j.changes ?? []) {
        const src = ok[Number(c.answer) - 1] ?? ok[0]!;
        changes.push({ network: net, change: String(c.change ?? ''), status: String(c.status ?? 'unknown'), date: c.date ? String(c.date) : null, effect: String(c.effect ?? 'none'), source: String(c.source ?? ''), evidence: [src.receipt?.hash ?? src.signal ?? ''].filter(Boolean) });
      }
    } catch (err) {
      newsLog.push({ network: net, extractionError: err instanceof Error ? err.message : String(err) });
    }
  }
  adjustments.push(...adjustmentsFromChanges(changes, byNet));
  (globalThis as any).__newsLog = newsLog;
}
const informed = options.map((o) => scoreOption(o, adjustments));
const informedAlloc = allocate(informed);
const changed = informed.map((s, i) => ({ id: s.id, label: s.label, before: baseline[i]!.total, after: s.total, allocBefore: baseAlloc[s.id], allocAfter: informedAlloc[s.id], because: adjustments.filter((a) => a.optionIds.includes(s.id)).map((a) => `${a.dimension} ${a.delta}: ${a.reason} [${a.evidence.join(', ')}]`) })).filter((c) => c.before !== c.after || c.allocBefore !== c.allocAfter);

const record = {
  version: 'truvian-staking-allocate/1', useCase: '#46 Institutional Staking Allocation Intelligence', startedAt, finishedAt: new Date().toISOString(),
  policy: POLICY, weights: WEIGHTS, facts, options,
  baseline: { scores: baseline, allocation: baseAlloc },
  telegraph: { ...ledger.summary(), yieldChecks, news: (globalThis as any).__newsLog ?? [], protocolChanges: changes },
  adjustments, informed: { scores: informed, allocation: informedAlloc }, changed,
  llm: use, calls: callLog,
};
mkdirSync(RUNS_DIR, { recursive: true });
const path = join(RUNS_DIR, `allocate-${startedAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(path, JSON.stringify({ record, ...(await signAnyMemo(record)) }, null, 2));
log(`wrote ${path}`);
for (const s of informed) console.log(`${s.id.padEnd(12)} base ${String(baseline.find((b) => b.id === s.id)!.total).padStart(6)} -> ${String(s.total).padStart(6)}  alloc ${baseAlloc[s.id]} -> ${informedAlloc[s.id]}  realYield ${s.realYield}`);
console.log('changed:', JSON.stringify(changed, null, 1));
console.log('yield checks:', yieldChecks.map((c) => `${c.option} ${c.miner}: ${c.answeredBps} vs ${c.primaryBps} ${c.verdict}`).join('\n'));
