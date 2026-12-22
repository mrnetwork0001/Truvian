/**
 * TOKEN_HOLDER_COUNT_GENERAL: how many distinct addresses hold a token.
 *
 * The count comes from explorers that index every holder of a token:
 * GeckoTerminal's token info on every chain it covers and, on Ethereum and
 * BNB Smart Chain, Ethplorer and Binplorer. The answer is the median of the
 * indexers that answered (two indexers: their mean, rounded). GoPlus
 * Security's holder count is read too and listed as a cross-check, used only
 * when no indexer answered: on 2026-12-22 it was 2.7% above the indexers for
 * USDT on Ethereum and 3.7% below them for USDC on Base, while GeckoTerminal
 * and Ethplorer agreed to 0.01%.
 *
 * The token is a contract address, or a symbol or name, looked up first in
 * Truvian's verified token table (src/config/tokens.ts) and then with
 * CoinGecko's coin search (the best-ranked coin whose symbol or name matches
 * exactly) and that coin's contract address on the chain.
 */
import type { SupportedChain } from '../config/chains.js';
import { KNOWN_TOKENS } from '../config/tokens.js';
import { LiveInputError, LiveNotFoundError, LiveUpstreamError, TtlCache, getListed, num, type SourceMiss, type SourceValue } from './common.js';

interface HolderChain {
  label: string;
  /** GeckoTerminal network id */
  gt: string;
  /** CoinGecko asset-platform id */
  cg: string;
  /** EIP-155 id, for GoPlus; null where GoPlus is not read */
  chainId: number | null;
  /** Key in the verified token table */
  table: SupportedChain | null;
  /** Ethplorer-family API on this chain */
  plorer: { name: string; base: string } | null;
  /** The chain's own coin, which is not a token contract */
  native: string[];
  evm: boolean;
}

export const HOLDER_CHAINS: Record<string, HolderChain> = {
  ethereum: { label: 'Ethereum', gt: 'eth', cg: 'ethereum', chainId: 1, table: 'ethereum', plorer: { name: 'Ethplorer', base: 'https://api.ethplorer.io' }, native: ['ETH'], evm: true },
  base: { label: 'Base', gt: 'base', cg: 'base', chainId: 8453, table: 'base', plorer: null, native: ['ETH'], evm: true },
  bsc: { label: 'BNB Smart Chain', gt: 'bsc', cg: 'binance-smart-chain', chainId: 56, table: 'bsc', plorer: { name: 'Binplorer', base: 'https://api.binplorer.com' }, native: ['BNB'], evm: true },
  arbitrum: { label: 'Arbitrum One', gt: 'arbitrum', cg: 'arbitrum-one', chainId: 42161, table: 'arbitrum', plorer: null, native: ['ETH'], evm: true },
  polygon: { label: 'Polygon PoS', gt: 'polygon_pos', cg: 'polygon-pos', chainId: 137, table: 'polygon', plorer: null, native: ['POL', 'MATIC'], evm: true },
  optimism: { label: 'OP Mainnet', gt: 'optimism', cg: 'optimistic-ethereum', chainId: 10, table: 'optimism', plorer: null, native: ['ETH'], evm: true },
  avalanche: { label: 'Avalanche C-Chain', gt: 'avax', cg: 'avalanche', chainId: 43114, table: 'avalanche', plorer: null, native: ['AVAX'], evm: true },
  linea: { label: 'Linea', gt: 'linea', cg: 'linea', chainId: 59144, table: 'linea', plorer: null, native: ['ETH'], evm: true },
  scroll: { label: 'Scroll', gt: 'scroll', cg: 'scroll', chainId: 534352, table: 'scroll', plorer: null, native: ['ETH'], evm: true },
  zksync: { label: 'ZKsync Era', gt: 'zksync', cg: 'zksync', chainId: 324, table: 'zksync', plorer: null, native: ['ETH'], evm: true },
  gnosis: { label: 'Gnosis', gt: 'xdai', cg: 'xdai', chainId: 100, table: 'gnosis', plorer: null, native: ['XDAI'], evm: true },
  solana: { label: 'Solana', gt: 'solana', cg: 'solana', chainId: null, table: null, plorer: null, native: ['SOL'], evm: false },
};

const ALIASES: Record<string, string> = {
  eth: 'ethereum', mainnet: 'ethereum', 'ethereum-mainnet': 'ethereum', '1': 'ethereum', erc20: 'ethereum', 'erc-20': 'ethereum',
  '8453': 'base', 'base-mainnet': 'base',
  bnb: 'bsc', 'bnb-chain': 'bsc', 'bnb-smart-chain': 'bsc', 'binance-smart-chain': 'bsc', binance: 'bsc', bep20: 'bsc', 'bep-20': 'bsc', '56': 'bsc',
  arb: 'arbitrum', 'arbitrum-one': 'arbitrum', '42161': 'arbitrum',
  matic: 'polygon', 'polygon-pos': 'polygon', pol: 'polygon', '137': 'polygon',
  op: 'optimism', 'op-mainnet': 'optimism', '10': 'optimism',
  avax: 'avalanche', 'avalanche-c-chain': 'avalanche', 'c-chain': 'avalanche', '43114': 'avalanche',
  '59144': 'linea', '534352': 'scroll', 'zksync-era': 'zksync', era: 'zksync', '324': 'zksync',
  xdai: 'gnosis', 'gnosis-chain': 'gnosis', '100': 'gnosis',
  sol: 'solana', spl: 'solana', 'solana-mainnet': 'solana',
};

export function parseHolderChain(raw: unknown): string {
  const given = String(raw ?? '').trim();
  if (!given) throw new LiveInputError('chain is required, e.g. ethereum');
  const s = given.toLowerCase().replace(/^eip155:/, '').replace(/[\s_]+/g, '-');
  for (const k of [s, s.replace(/-(main-?net|network|chain)$/, '')]) {
    if (Object.hasOwn(HOLDER_CHAINS, k)) return k;
    if (Object.hasOwn(ALIASES, k)) return ALIASES[k]!;
  }
  throw new LiveInputError(`unknown chain "${given.slice(0, 40)}": supported are ${Object.keys(HOLDER_CHAINS).join(', ')}`);
}

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type TokenRef = { address: string; symbol: string | null; from: string } | { address: null; query: string };

/** A contract address as given, or the symbol or name to look up ("USDC", "Tether USD", "Pepe (PEPE)"). */
export function parseTokenInput(raw: unknown, chainKey: string): TokenRef {
  const s = String(raw ?? '').trim();
  if (!s) throw new LiveInputError('token is required: a contract address, symbol or name');
  if (s.length > 120) throw new LiveInputError('the token may be at most 120 characters');
  const chain = HOLDER_CHAINS[chainKey]!;
  const addr = s.match(/0x[0-9a-fA-F]{40}/)?.[0];
  if (addr) {
    if (!chain.evm) throw new LiveInputError(`${addr} is an EVM address, not a ${chain.label} token address`);
    return { address: addr, symbol: null, from: 'the request' };
  }
  if (!chain.evm && SOLANA_ADDRESS.test(s)) return { address: s, symbol: null, from: 'the request' };
  if (/^0x/i.test(s)) throw new LiveInputError(`"${s.slice(0, 50)}" is not a 20-byte contract address`);
  const paren = /^(.*?)\s*\(\s*\$?([A-Za-z0-9.]{1,15})\s*\)\s*$/.exec(s);
  const query = (paren ? paren[2]! : s).replace(/^\$/, '').replace(/\s+token$/i, '').trim();
  return { address: null, query };
}

const searchCache = new TtlCache<Record<string, string> | null>(24 * 3600_000, 2000);

interface Resolved { address: string; symbol: string | null; name: string | null; from: string }

/** A symbol or name → a contract address on the chain. */
async function resolveToken(query: string, chainKey: string): Promise<Resolved> {
  const chain = HOLDER_CHAINS[chainKey]!;
  const upper = query.toUpperCase();
  if (chain.native.includes(upper) || (chainKey === 'ethereum' && /^ether(eum)?$/i.test(query))) {
    throw new LiveInputError(`${upper === 'MATIC' ? 'POL' : upper} is ${chain.label}'s own coin, not a token contract, so explorers count no token holders for it${chain.evm ? '; ask for its wrapped token (e.g. WETH) or give a contract address' : ''}`);
  }
  const table = chain.table ? KNOWN_TOKENS[chain.table] ?? {} : {};
  const knownKey = Object.keys(table).find((k) => k.toUpperCase() === upper);
  if (knownKey) return { address: table[knownKey]!.address, symbol: knownKey, name: null, from: "Truvian's verified token table" };
  const key = `${chainKey}|${query.toLowerCase()}`;
  let platforms: Record<string, string> | null | undefined = searchCache.get(key);
  let coin: { id: string; symbol: string; name: string } | null = null;
  if (platforms === undefined) {
    const found = await getListed(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(query)}`, { timeoutMs: 8_000 });
    const coins: Array<{ id: string; symbol: string; name: string; market_cap_rank: number | null }> = Array.isArray(found?.coins) ? found.coins : [];
    const q = query.toLowerCase();
    const byRank = (a: { market_cap_rank: number | null }, b: { market_cap_rank: number | null }) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9);
    const exact = coins.filter((c) => c.symbol?.toUpperCase() === upper || c.name?.toLowerCase() === q).sort(byRank);
    // "Tether USD" for Tether, "Chainlink token" for Chainlink: a ranked coin whose name begins the text, or the text begins its name.
    const near = coins.filter((c) => c.market_cap_rank !== null && c.market_cap_rank <= 500 && c.name
      && (q.startsWith(`${c.name.toLowerCase()} `) || c.name.toLowerCase().startsWith(`${q} `))).sort(byRank);
    coin = exact[0] ?? near[0] ?? null;
    if (!coin) {
      searchCache.set(key, null);
      throw new LiveNotFoundError(`no token with the symbol or name "${query}" in CoinGecko's coin search; give the contract address`);
    }
    const detail = await getListed(`https://api.coingecko.com/api/v3/coins/${encodeURIComponent(coin.id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`, { timeoutMs: 8_000 });
    const fresh: Record<string, string> = { ...(detail?.platforms ?? {}), __id: coin.id, __symbol: coin.symbol, __name: coin.name };
    searchCache.set(key, fresh);
    platforms = fresh;
  }
  if (!platforms) throw new LiveNotFoundError(`no token with the symbol or name "${query}" in CoinGecko's coin search; give the contract address`);
  const address = platforms[chain.cg];
  const label = `${platforms.__name} (${String(platforms.__symbol).toUpperCase()})`;
  if (!address) throw new LiveNotFoundError(`${label} has no contract on ${chain.label} in CoinGecko's records; give the contract address`);
  return { address, symbol: String(platforms.__symbol).toUpperCase(), name: String(platforms.__name), from: `CoinGecko's coin search (${platforms.__id})` };
}

interface Count { value: number; as_of?: string | null; symbol?: string | null; name?: string | null }

async function geckoTerminal(chain: HolderChain, address: string): Promise<Count | null> {
  const d = await getListed(`https://api.geckoterminal.com/api/v2/networks/${chain.gt}/tokens/${address}/info`, { timeoutMs: 8_000 });
  const a = d?.data?.attributes;
  const value = num(a?.holders?.count);
  return value ? { value, as_of: a.holders.last_updated ?? null, symbol: a.symbol ?? null, name: a.name ?? null } : null;
}

async function plorer(base: string, address: string): Promise<Count | null> {
  const d = await getListed(`${base}/getTokenInfo/${address}?apiKey=freekey`, { timeoutMs: 8_000 });
  const value = num(d?.holdersCount);
  return value ? { value, as_of: d.lastUpdated ? new Date(Number(d.lastUpdated) * 1000).toISOString() : null, symbol: d.symbol ?? null, name: d.name ?? null } : null;
}

async function goPlus(chainId: number, address: string): Promise<Count | null> {
  const lower = address.toLowerCase();
  const d = await getListed(`https://api.gopluslabs.io/api/v1/token_security/${chainId}?contract_addresses=${lower}`, { timeoutMs: 8_000 });
  const r = d?.result?.[lower];
  const value = num(r?.holder_count);
  return value ? { value, symbol: r.token_symbol ?? null, name: r.token_name ?? null } : null;
}

export interface HoldersAnswer {
  answer: string; brief: string; token: string; token_address: string; token_symbol: string | null; token_name: string | null;
  chain: string; chain_label: string; holders_count: number; as_of: string | null; method: string; resolved_from: string;
  sources: SourceValue[]; cross_checks: SourceValue[]; missed: SourceMiss[]; source: string; read_at: string;
}

const cache = new TtlCache<HoldersAnswer>(10 * 60_000, 2000);

export async function holderCount(rawToken: unknown, rawChain: unknown): Promise<HoldersAnswer> {
  const chainKey = parseHolderChain(rawChain);
  const chain = HOLDER_CHAINS[chainKey]!;
  const ref = parseTokenInput(rawToken, chainKey);
  const resolved: Resolved = ref.address !== null ? { address: ref.address, symbol: null, name: null, from: ref.from } : await resolveToken(ref.query, chainKey);
  const address = chain.evm ? resolved.address.toLowerCase() : resolved.address;
  const key = `${chainKey}|${address}`;
  const hit = cache.get(key);
  if (hit) return { ...hit, token: String(rawToken).trim() };

  const readers: Array<{ name: string; primary: boolean; read: () => Promise<Count | null> }> = [
    { name: 'GeckoTerminal', primary: true, read: () => geckoTerminal(chain, address) },
  ];
  if (chain.plorer) readers.push({ name: chain.plorer.name, primary: true, read: () => plorer(chain.plorer!.base, address) });
  if (chain.chainId) readers.push({ name: 'GoPlus Security', primary: false, read: () => goPlus(chain.chainId!, address) });
  const settled = await Promise.allSettled(readers.map((r) => r.read()));
  type Read = SourceValue & { symbol: string | null; tokenName: string | null };
  const primary: Read[] = [];
  const cross: Read[] = [];
  const missed: SourceMiss[] = [];
  settled.forEach((s, i) => {
    const r = readers[i]!;
    if (s.status === 'fulfilled' && s.value) (r.primary ? primary : cross).push({ name: r.name, value: s.value.value, as_of: s.value.as_of ?? null, symbol: s.value.symbol ?? null, tokenName: s.value.name ?? null });
    else missed.push({ name: r.name, error: s.status === 'rejected' ? (s.reason instanceof Error ? s.reason.message : String(s.reason)).slice(0, 160) : 'no holder count for this token' });
  });
  const used = primary.length ? primary : cross;
  if (!used.length) {
    if (missed.every((m) => m.error === 'no holder count for this token')) throw new LiveNotFoundError(`no explorer holds a holder count for ${address} on ${chain.label}`);
    throw new LiveUpstreamError(`no explorer answered for ${address} on ${chain.label}: ${missed.map((m) => `${m.name}: ${m.error}`).join('; ')}`);
  }
  const sorted = used.map((s) => s.value).sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const count = Math.round(sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2);
  const symbol = (resolved.symbol ?? [...primary, ...cross].map((s) => s.symbol).find((x) => x) ?? null)?.toString().toUpperCase() ?? null;
  const name = resolved.name ?? [...primary, ...cross].map((s) => s.tokenName).find((x) => x) ?? null;
  const strip = (s: SourceValue & { symbol?: unknown; tokenName?: unknown }): SourceValue => ({ name: s.name, value: s.value, as_of: s.as_of ?? null });
  const fmt = (n: number) => n.toLocaleString('en-US');
  const what = `${symbol ?? 'the token'}${name && name.toUpperCase() !== symbol ? ` (${name})` : ''} at ${chain.evm ? address : resolved.address} on ${chain.label}`;
  const out: HoldersAnswer = {
    answer: `${what} has ${fmt(count)} holders (distinct addresses holding it): ${primary.length
      ? `${primary.length === 1 ? 'the count' : primary.length === 2 ? 'the mean of the counts' : 'the median of the counts'} of ${primary.map((s) => `${s.name} ${fmt(s.value)}`).join(' and ')}, read live`
      : `GoPlus Security's count, read live, as no explorer index answered`}.`
      + (primary.length && cross.length ? ` Cross-check: GoPlus Security counts ${fmt(cross[0]!.value)}.` : '')
      + (resolved.from !== 'the request' ? ` Token found by ${resolved.from}.` : ''),
    brief: `${symbol ?? address} on ${chain.label}: ${fmt(count)} holders`,
    token: String(rawToken).trim(),
    token_address: chain.evm ? address : resolved.address,
    token_symbol: symbol,
    token_name: name,
    chain: chainKey,
    chain_label: chain.label,
    holders_count: count,
    as_of: used.map((s) => s.as_of).find((a) => a) ?? null,
    method: primary.length ? `median of ${primary.length} holder index${primary.length === 1 ? '' : 'es'} (${primary.map((s) => s.name).join(', ')})` : 'GoPlus Security holder count (no index answered)',
    resolved_from: resolved.from,
    sources: used.map(strip),
    cross_checks: primary.length ? cross.map(strip) : [],
    missed,
    source: used.map((s) => s.name).join('; '),
    read_at: new Date().toISOString(),
  };
  cache.set(key, out);
  return out;
}
