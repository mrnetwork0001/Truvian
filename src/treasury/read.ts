/**
 * The treasury desk's direct reads (Ethereum use case #51): everything the
 * report states as "chain" comes from here, and every address is checked
 * against what it says it is before its number is used.
 */
import { createHash } from 'node:crypto';
import { parseAbi, type PublicClient } from 'viem';
import { AAVE_POOL, BASE_PORTAL, EXIT_POOLS, LITE_PSM, SUSDS, type Deployment, type ExitPool, type Stablecoin, type Symbol } from './assets.js';
import { tryRead } from './rpc.js';
import { aaveApyPct, perSecondApyPct } from './rules.js';

const erc20 = parseAbi([
  'function totalSupply() view returns (uint256)', 'function balanceOf(address) view returns (uint256)',
  'function symbol() view returns (string)', 'function decimals() view returns (uint8)',
  'function l1Token() view returns (address)', 'function remoteToken() view returns (address)',
]);
const feed = parseAbi(['function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)', 'function description() view returns (string)']);
const aavePool = parseAbi(['function getReserveData(address) view returns ((uint256,uint128,uint128,uint128,uint128,uint128,uint40,uint16,address,address,address,address,uint128,uint128,uint128))']);
const curve = parseAbi(['function coins(uint256) view returns (address)']);
const univ3 = parseAbi(['function token0() view returns (address)', 'function token1() view returns (address)']);
const psm = parseAbi(['function gem() view returns (address)', 'function pocket() view returns (address)', 'function tin() view returns (uint256)', 'function tout() view returns (uint256)']);
const susds = parseAbi(['function ssr() view returns (uint256)', 'function asset() view returns (address)']);
const portal = parseAbi(['function proofMaturityDelaySeconds() view returns (uint256)', 'function disputeGameFinalityDelaySeconds() view returns (uint256)']);

export interface PriceRead { value: number | null; updatedAt: string | null; source: string | null; error: string | null }

export async function readChainlink(s: Stablecoin): Promise<PriceRead> {
  const want = `${s.symbol} / USD`;
  const r = await tryRead('ethereum', async (c: PublicClient) => {
    const [desc, round] = await Promise.all([
      c.readContract({ address: s.chainlinkUsd, abi: feed, functionName: 'description' }),
      c.readContract({ address: s.chainlinkUsd, abi: feed, functionName: 'latestRoundData' }),
    ]);
    if (desc !== want) throw new Error(`feed ${s.chainlinkUsd} describes itself as "${desc}", not "${want}"`);
    return { value: Number(round[1]) / 1e8, updatedAt: new Date(Number(round[3]) * 1000).toISOString() };
  });
  return { value: r.value?.value ?? null, updatedAt: r.value?.updatedAt ?? null, source: r.source, error: r.error };
}

export interface SupplyRead { whole: number | null; raw: string | null; issuanceEvidence: string; issuance: Deployment['issuance']; source: string | null; error: string | null }

/** totalSupply, after checking symbol and decimals; and for a token said to be bridged, which Ethereum token it is a copy of. */
export async function readSupply(s: Stablecoin, d: Deployment): Promise<SupplyRead> {
  const r = await tryRead(d.chain, async (c: PublicClient) => {
    const [sym, dec, supply] = await Promise.all([
      c.readContract({ address: d.address, abi: erc20, functionName: 'symbol' }),
      c.readContract({ address: d.address, abi: erc20, functionName: 'decimals' }),
      c.readContract({ address: d.address, abi: erc20, functionName: 'totalSupply' }),
    ]);
    if (sym !== s.symbol || dec !== d.decimals) throw new Error(`${d.address} on ${d.chain} is ${sym} with ${dec} decimals, not ${s.symbol}/${d.decimals}`);
    return supply;
  });
  let issuance = d.issuance;
  let evidence = d.issuance === 'issuer-native' ? 'issuer-native contract' : 'not checked';
  if (d.chain === 'base' && d.issuance !== 'issuer-native') {
    const origin = await tryRead('base', async (c: PublicClient) => {
      for (const fn of ['remoteToken', 'l1Token'] as const) {
        try { return { fn, addr: await c.readContract({ address: d.address, abi: erc20, functionName: fn }) }; } catch { /* next */ }
      }
      return null;
    });
    const ethAddr = s.deployments.find((x) => x.chain === 'ethereum')?.address.toLowerCase();
    if (origin.value && origin.value.addr.toLowerCase() === ethAddr) {
      issuance = 'bridged';
      evidence = `${origin.value.fn}() on Base returns ${origin.value.addr}, the Ethereum ${s.symbol} contract`;
    } else {
      issuance = d.issuance === 'bridged' && origin.value ? 'bridged' : 'unknown';
      evidence = origin.value ? `${origin.value.fn}() returns ${origin.value.addr}` : 'the token has neither remoteToken() nor l1Token()';
    }
  }
  return { whole: r.value !== null ? Number(r.value) / 10 ** d.decimals : null, raw: r.value?.toString() ?? null, issuance, issuanceEvidence: evidence, source: r.source, error: r.error };
}

export interface AaveRead { apyPct: number | null; availableUsdUnits: number | null; aToken: string | null; source: string | null; error: string | null }

/** Aave v3: supply APY from currentLiquidityRate, and the underlying the aToken holds (what can be withdrawn now). */
export async function readAave(s: Stablecoin, chain: 'ethereum' | 'base'): Promise<AaveRead> {
  const d = s.deployments.find((x) => x.chain === chain)!;
  const r = await tryRead(chain, async (c: PublicClient) => {
    const data = await c.readContract({ address: AAVE_POOL[chain], abi: aavePool, functionName: 'getReserveData', args: [d.address] });
    const aToken = data[8];
    if (/^0x0{40}$/i.test(aToken)) throw new Error(`Aave v3 on ${chain} has no ${s.symbol} reserve`);
    const held = await c.readContract({ address: d.address, abi: erc20, functionName: 'balanceOf', args: [aToken] });
    return { rate: data[2], aToken, held };
  });
  return {
    apyPct: r.value ? aaveApyPct(BigInt(r.value.rate)) : null,
    availableUsdUnits: r.value ? Number(r.value.held) / 10 ** d.decimals : null,
    aToken: r.value?.aToken ?? null, source: r.source, error: r.error,
  };
}

export interface PoolRead { pool: ExitPool; balances: Partial<Record<Symbol, number>>; source: string | null; error: string | null }

/** A pool's coins (checked against the registry) and how much of each it holds, in whole tokens. */
export async function readPool(p: ExitPool, coins: Stablecoin[]): Promise<PoolRead> {
  const r = await tryRead('ethereum', async (c: PublicClient) => {
    const addrs = p.kind === 'curve'
      ? await Promise.all(p.coins.map((_, i) => c.readContract({ address: p.address, abi: curve, functionName: 'coins', args: [BigInt(i)] })))
      : await Promise.all([c.readContract({ address: p.address, abi: univ3, functionName: 'token0' }), c.readContract({ address: p.address, abi: univ3, functionName: 'token1' })]);
    const out: Partial<Record<Symbol, number>> = {};
    for (const [i, sym] of p.coins.entries()) {
      const d = coins.find((x) => x.symbol === sym)!.deployments.find((x) => x.chain === 'ethereum')!;
      if (addrs[i]!.toLowerCase() !== d.address.toLowerCase()) throw new Error(`${p.label}: coin ${i} is ${addrs[i]}, not ${sym}`);
      out[sym] = Number(await c.readContract({ address: d.address, abi: erc20, functionName: 'balanceOf', args: [p.address] })) / 10 ** d.decimals;
    }
    return out;
  });
  return { pool: p, balances: r.value ?? {}, source: r.source, error: r.error };
}

export interface PsmRead { pocketUsdc: number | null; tinPct: number | null; toutPct: number | null; source: string | null; error: string | null }

export async function readPsm(usdc: `0x${string}`): Promise<PsmRead> {
  const r = await tryRead('ethereum', async (c: PublicClient) => {
    const [gem, pocket, tin, tout] = await Promise.all((['gem', 'pocket', 'tin', 'tout'] as const).map((fn) => c.readContract({ address: LITE_PSM.address, abi: psm, functionName: fn }) as Promise<unknown>));
    if (String(gem).toLowerCase() !== usdc.toLowerCase() || String(pocket).toLowerCase() !== LITE_PSM.pocket.toLowerCase()) throw new Error(`LitePSM gem ${String(gem)} / pocket ${String(pocket)} are not the expected USDC / pocket`);
    const held = await c.readContract({ address: usdc, abi: erc20, functionName: 'balanceOf', args: [LITE_PSM.pocket] });
    return { pocket: Number(held) / 1e6, tin: Number(tin as bigint) / 1e16, tout: Number(tout as bigint) / 1e16 };
  });
  return { pocketUsdc: r.value?.pocket ?? null, tinPct: r.value?.tin ?? null, toutPct: r.value?.tout ?? null, source: r.source, error: r.error };
}

export async function readSavingsRate(usds: `0x${string}`): Promise<{ apyPct: number | null; source: string | null; error: string | null }> {
  const r = await tryRead('ethereum', async (c: PublicClient) => {
    const [rate, asset] = await Promise.all([c.readContract({ address: SUSDS, abi: susds, functionName: 'ssr' }), c.readContract({ address: SUSDS, abi: susds, functionName: 'asset' })]);
    if (asset.toLowerCase() !== usds.toLowerCase()) throw new Error(`sUSDS asset is ${asset}, not USDS`);
    return perSecondApyPct(rate);
  });
  return { apyPct: r.value, source: r.source, error: r.error };
}

export async function readBaseWithdrawalDelay(): Promise<{ proofMaturitySec: number | null; gameFinalitySec: number | null; source: string | null; error: string | null }> {
  const r = await tryRead('ethereum', async (c: PublicClient) => {
    const proof = await c.readContract({ address: BASE_PORTAL, abi: portal, functionName: 'proofMaturityDelaySeconds' });
    const game = await c.readContract({ address: BASE_PORTAL, abi: portal, functionName: 'disputeGameFinalityDelaySeconds' }).catch(() => null);
    return { proof: Number(proof), game: game === null ? null : Number(game) };
  });
  return { proofMaturitySec: r.value?.proof ?? null, gameFinalitySec: r.value?.game ?? null, source: r.source, error: r.error };
}

/** Fetch an issuer page again: does it still answer, and does it still carry the quoted marker? */
export async function recheckPage(url: string, marker: string | null): Promise<{ status: number | null; markerFound: boolean | null; sha256: string | null; bytes: number | null; error: string | null }> {
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; treasury-desk/1.0)', accept: 'text/html,application/xhtml+xml' }, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
    const body = await res.text();
    return { status: res.status, markerFound: marker ? body.toLowerCase().includes(marker.toLowerCase()) : null, sha256: createHash('sha256').update(body).digest('hex'), bytes: body.length, error: null };
  } catch (err) {
    return { status: null, markerFound: null, sha256: null, bytes: null, error: err instanceof Error ? err.message.slice(0, 160) : String(err) };
  }
}

export { EXIT_POOLS };
