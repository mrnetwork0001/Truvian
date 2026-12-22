/**
 * GAS_PRICE_GENERAL: the current gas price on an EVM chain, in gwei, and the
 * US-dollar cost of a standard 21,000-gas transfer at that price.
 *
 * The gas price is the median of eth_gasPrice read at once from the chain's
 * public RPC endpoints, each run by a different provider; the answer lists
 * every endpoint's own value. Each endpoint's eth_chainId is checked once
 * before its gas price is used, so an endpoint serving another chain is never
 * counted. The transfer cost is 21,000 gas times that price times the
 * chain's own coin in US dollars (the median of US-dollar markets, as the
 * crypto price miner reads it). On rollups this is the L2 execution fee
 * only: the L1 data fee is charged on top and depends on the transaction's
 * size.
 *
 * Every endpoint below answered eth_gasPrice without a key from the server
 * on 2026-12-22.
 */
import { formatUnits } from 'viem';
import { cryptoPrice } from './crypto.js';
import { LiveInputError, LiveUpstreamError, TtlCache, UA, type SourceMiss } from './common.js';

interface GasChain { label: string; chainId: number; native: string; rpcs: string[] }

export const GAS_CHAINS: Record<string, GasChain> = {
  ethereum: { label: 'Ethereum', chainId: 1, native: 'ETH', rpcs: ['https://eth.drpc.org', 'https://rpc.mevblocker.io', 'https://ethereum-rpc.publicnode.com', 'https://eth-pokt.nodies.app', 'https://1.rpc.thirdweb.com', 'https://cloudflare-eth.com', 'https://gateway.tenderly.co/public/mainnet'] },
  base: { label: 'Base', chainId: 8453, native: 'ETH', rpcs: ['https://mainnet.base.org', 'https://base.drpc.org', 'https://base-rpc.publicnode.com', 'https://base-pokt.nodies.app', 'https://8453.rpc.thirdweb.com', 'https://base-mainnet.public.blastapi.io', 'https://gateway.tenderly.co/public/base'] },
  arbitrum: { label: 'Arbitrum One', chainId: 42161, native: 'ETH', rpcs: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum.drpc.org', 'https://arbitrum-one-rpc.publicnode.com', 'https://arb-pokt.nodies.app', 'https://42161.rpc.thirdweb.com', 'https://arbitrum-one.public.blastapi.io'] },
  optimism: { label: 'OP Mainnet', chainId: 10, native: 'ETH', rpcs: ['https://mainnet.optimism.io', 'https://optimism.drpc.org', 'https://optimism-rpc.publicnode.com', 'https://op-pokt.nodies.app', 'https://10.rpc.thirdweb.com'] },
  polygon: { label: 'Polygon PoS', chainId: 137, native: 'POL', rpcs: ['https://polygon.drpc.org', 'https://rpc-mainnet.matic.quiknode.pro', 'https://137.rpc.thirdweb.com', 'https://polygon-bor-rpc.publicnode.com'] },
  bsc: { label: 'BNB Smart Chain', chainId: 56, native: 'BNB', rpcs: ['https://bsc-dataseed.binance.org', 'https://bsc-dataseed1.defibit.io', 'https://bsc-dataseed1.ninicoin.io', 'https://bsc-rpc.publicnode.com', 'https://bsc.drpc.org', 'https://56.rpc.thirdweb.com'] },
  avalanche: { label: 'Avalanche C-Chain', chainId: 43114, native: 'AVAX', rpcs: ['https://api.avax.network/ext/bc/C/rpc', 'https://avalanche-c-chain-rpc.publicnode.com', 'https://avalanche.drpc.org', 'https://43114.rpc.thirdweb.com'] },
  linea: { label: 'Linea', chainId: 59144, native: 'ETH', rpcs: ['https://rpc.linea.build', 'https://linea.drpc.org', 'https://linea-rpc.publicnode.com', 'https://59144.rpc.thirdweb.com'] },
  scroll: { label: 'Scroll', chainId: 534352, native: 'ETH', rpcs: ['https://rpc.scroll.io', 'https://scroll.drpc.org', 'https://scroll-rpc.publicnode.com', 'https://534352.rpc.thirdweb.com'] },
  zksync: { label: 'ZKsync Era', chainId: 324, native: 'ETH', rpcs: ['https://mainnet.era.zksync.io', 'https://zksync.drpc.org', 'https://324.rpc.thirdweb.com'] },
  gnosis: { label: 'Gnosis', chainId: 100, native: 'XDAI', rpcs: ['https://rpc.gnosischain.com', 'https://gnosis.drpc.org', 'https://gnosis-rpc.publicnode.com', 'https://100.rpc.thirdweb.com'] },
  mantle: { label: 'Mantle', chainId: 5000, native: 'MNT', rpcs: ['https://rpc.mantle.xyz', 'https://mantle-rpc.publicnode.com'] },
  celo: { label: 'Celo', chainId: 42220, native: 'CELO', rpcs: ['https://forno.celo.org', 'https://celo-rpc.publicnode.com'] },
  sonic: { label: 'Sonic', chainId: 146, native: 'S', rpcs: ['https://rpc.soniclabs.com', 'https://sonic.drpc.org', 'https://sonic-rpc.publicnode.com'] },
  unichain: { label: 'Unichain', chainId: 130, native: 'ETH', rpcs: ['https://mainnet.unichain.org', 'https://unichain.drpc.org', 'https://unichain-rpc.publicnode.com'] },
  monad: { label: 'Monad', chainId: 143, native: 'MON', rpcs: ['https://rpc.monad.xyz', 'https://monad.drpc.org'] },
};

const ALIASES: Record<string, string> = {
  eth: 'ethereum', mainnet: 'ethereum', 'ethereum-mainnet': 'ethereum', '1': 'ethereum', ether: 'ethereum',
  'base-mainnet': 'base', '8453': 'base',
  arb: 'arbitrum', 'arbitrum-one': 'arbitrum', '42161': 'arbitrum',
  op: 'optimism', 'op-mainnet': 'optimism', '10': 'optimism',
  matic: 'polygon', 'polygon-pos': 'polygon', pol: 'polygon', '137': 'polygon',
  bnb: 'bsc', 'bnb-chain': 'bsc', 'bnb-smart-chain': 'bsc', 'binance-smart-chain': 'bsc', binance: 'bsc', 'bsc-mainnet': 'bsc', '56': 'bsc',
  avax: 'avalanche', 'avalanche-c-chain': 'avalanche', 'c-chain': 'avalanche', '43114': 'avalanche',
  '59144': 'linea', '534352': 'scroll',
  'zksync-era': 'zksync', era: 'zksync', 'zk-sync': 'zksync', '324': 'zksync',
  xdai: 'gnosis', 'gnosis-chain': 'gnosis', '100': 'gnosis',
  '5000': 'mantle', '42220': 'celo', '146': 'sonic', '130': 'unichain', '143': 'monad',
};

/** "Ethereum", "eth", "Base Mainnet", "BNB Smart Chain", "eip155:42161" → a key of GAS_CHAINS. */
export function parseGasChain(raw: unknown): string {
  const given = String(raw ?? '').trim();
  if (!given) throw new LiveInputError('chain is required, e.g. ethereum');
  const s = given.toLowerCase().replace(/^eip155:/, '').replace(/[\s_]+/g, '-');
  for (const k of [s, s.replace(/-(main-?net|network|chain)$/, '')]) {
    if (Object.hasOwn(GAS_CHAINS, k)) return k;
    if (Object.hasOwn(ALIASES, k)) return ALIASES[k]!;
  }
  if (/^(bitcoin|btc|solana|sol|tron|trx|ton|cardano|ada|xrp|ripple)$/.test(s)) {
    throw new LiveInputError(`${given} is not an EVM chain, so it has no gas price in gwei`);
  }
  throw new LiveInputError(`unknown chain "${given.slice(0, 40)}": supported are ${Object.keys(GAS_CHAINS).join(', ')}`);
}

async function rpc(url: string, method: string): Promise<string> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }),
    signal: AbortSignal.timeout(4_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (typeof d.result !== 'string' || !/^0x[0-9a-f]+$/i.test(d.result)) throw new Error(d.error?.message ? `RPC error: ${String(d.error.message).slice(0, 100)}` : 'no result');
  return d.result;
}

/** Endpoints whose eth_chainId was checked: true when it is the chain it is listed under. */
const chainChecked = new Map<string, Promise<boolean>>();

function servesChain(url: string, chainId: number): Promise<boolean> {
  let p = chainChecked.get(url);
  if (!p) {
    p = rpc(url, 'eth_chainId').then((hex) => Number(BigInt(hex)) === chainId);
    // A failed check is retried on the next request rather than remembered.
    p.catch(() => chainChecked.delete(url));
    chainChecked.set(url, p);
  }
  return p;
}

const host = (url: string) => new URL(url).host;

function bigMedian(xs: bigint[]): bigint {
  const s = [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2n;
}

export interface GasAnswer {
  answer: string; brief: string; chain: string; chain_label: string; chain_id: number;
  gas_price_gwei: number; gas_price_wei: string; transfer_fee_usd: number | null; transfer_fee_native: number;
  native_symbol: string; native_price_usd: number | null; as_of: string; method: string;
  sources: Array<{ name: string; gas_price_gwei: number; gas_price_wei: string }>; missed: SourceMiss[]; source: string; note: string | null;
}

const cache = new TtlCache<GasAnswer>(10_000, 100);

export async function gasPrice(raw: unknown): Promise<GasAnswer> {
  const key = parseGasChain(raw);
  const hit = cache.get(key);
  if (hit) return hit;
  const chain = GAS_CHAINS[key]!;
  // The coin's price is read alongside the endpoints, not after them.
  const pricing = cryptoPrice(chain.native).then((p) => ({ ok: true as const, usd: p.price_usd }), (err: unknown) => ({ ok: false as const, err }));
  const settled = await Promise.allSettled(chain.rpcs.map(async (url) => {
    const [ok, hex] = await Promise.all([servesChain(url, chain.chainId), rpc(url, 'eth_gasPrice')]);
    if (!ok) throw new Error(`answers for another chain than ${chain.chainId}`);
    return BigInt(hex);
  }));
  const reads: Array<{ name: string; wei: bigint }> = [];
  const missed: SourceMiss[] = [];
  settled.forEach((s, i) => {
    const name = host(chain.rpcs[i]!);
    if (s.status === 'fulfilled') reads.push({ name, wei: s.value });
    else missed.push({ name, error: (s.reason instanceof Error ? s.reason.message : String(s.reason)).slice(0, 160) });
  });
  if (!reads.length) throw new LiveUpstreamError(`no ${chain.label} RPC endpoint answered eth_gasPrice: ${missed.map((m) => `${m.name}: ${m.error}`).join('; ')}`);
  const wei = bigMedian(reads.map((r) => r.wei));
  const asOf = new Date().toISOString();
  const gwei = Number(Number(formatUnits(wei, 9)).toFixed(6));
  const feeNative = Number(formatUnits(wei * 21_000n, 18));
  const priced = await pricing;
  const nativeUsd: number | null = priced.ok ? priced.usd : null;
  const note: string | null = priced.ok ? null
    : `the ${chain.native} price could not be read, so the transfer cost is given in ${chain.native} only (${priced.err instanceof Error ? priced.err.message : String(priced.err)})`;
  const feeUsd = nativeUsd === null ? null : Number((feeNative * nativeUsd).toFixed(6));
  const rollup = !['ethereum', 'polygon', 'bsc', 'avalanche', 'gnosis', 'celo', 'sonic', 'monad'].includes(key);
  const sources = reads.map((r) => ({ name: r.name, gas_price_gwei: Number(Number(formatUnits(r.wei, 9)).toFixed(6)), gas_price_wei: r.wei.toString() }));
  const out: GasAnswer = {
    answer: `Gas on ${chain.label} is ${gwei} gwei now (${asOf.slice(0, 19)}Z): the median eth_gasPrice of ${reads.length} public RPC endpoint${reads.length === 1 ? '' : 's'} read at once (${sources.map((s) => `${s.name} ${s.gas_price_gwei}`).join(', ')}).`
      + (feeUsd !== null
        ? ` A standard 21,000-gas transfer costs ${feeNative.toPrecision(4)} ${chain.native}, about ${feeUsd} US dollars at ${chain.native} ${nativeUsd} US dollars${rollup ? ' (the L2 execution fee; the L1 data fee is charged on top)' : ''}.`
        : ` A standard 21,000-gas transfer costs ${feeNative.toPrecision(4)} ${chain.native}.`),
    brief: `${chain.label} gas ${gwei} gwei`,
    chain: key,
    chain_label: chain.label,
    chain_id: chain.chainId,
    gas_price_gwei: gwei,
    gas_price_wei: wei.toString(),
    transfer_fee_usd: feeUsd,
    transfer_fee_native: Number(feeNative.toPrecision(8)),
    native_symbol: chain.native,
    native_price_usd: nativeUsd,
    as_of: asOf,
    method: `median eth_gasPrice of ${reads.length} RPC endpoints, each checked with eth_chainId; transfer fee = 21000 x gas price x ${chain.native}/USD`,
    sources,
    missed,
    source: `${reads.map((r) => r.name).join('; ')}${nativeUsd !== null ? `; ${chain.native}/USD median of US-dollar markets` : ''}`,
    note,
  };
  cache.set(key, out);
  return out;
}
