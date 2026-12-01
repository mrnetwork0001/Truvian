/**
 * The tokenised-asset desk's chain reads (Ethereum use case #52). Everything
 * is read at ONE pinned block (Ethereum's finalized block when the run
 * starts), so every figure in a memo can be read again later at that block
 * number and must come out the same: that is what makes a memo
 * reconstructible (Telegraph Mission 03).
 *
 * Every read is recorded as a ChainRead (contract, call, block, value, the
 * endpoint that answered), and failed reads are kept with their error rather
 * than dropped.
 */
import { decodeErrorResult, encodeFunctionData, keccak256, parseAbi, parseAbiItem, toHex, type Hex, type PublicClient } from 'viem';
import { readAny, tryRead } from '../treasury/rpc.js';
import type { ControlRead, NavSource, TokenisedAsset } from './assets.js';

export interface Pin { number: string; hash: string; timestamp: string; tag: 'finalized'; source: string }

export interface ChainRead {
  id: string;
  what: string;
  contract: string;
  call: string;
  block: string;
  value: unknown;
  source: string | null;
  error: string | null;
}

const EIP1967_IMPL = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const EIP1967_ADMIN = '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103';
const erc20 = parseAbi([
  'function name() view returns (string)', 'function symbol() view returns (string)', 'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)', 'function balanceOf(address) view returns (uint256)', 'function transfer(address,uint256) returns (bool)',
]);
const safeAbi = parseAbi(['function getThreshold() view returns (uint256)', 'function getOwners() view returns (address[])']);
const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)');
const ZERO = '0x0000000000000000000000000000000000000000';

/** A fresh address no allowlist can contain: derived from a fixed label, so every run tests the same one. */
export const PROBE_RECIPIENT = (`0x${keccak256(toHex('truvian-tokenised-desk/transfer-probe/v1')).slice(-40)}`) as `0x${string}`;

const round8 = (n: number) => Math.round(n * 1e8) / 1e8;
const jsonable = (v: unknown): unknown => (typeof v === 'bigint' ? v.toString() : Array.isArray(v) ? v.map(jsonable) : v);
const short = (err: unknown) => (err instanceof Error ? err.message : String(err)).split('\n')[0]!.slice(0, 200);

export async function pinFinalized(): Promise<Pin> {
  const r = await readAny('ethereum', (c) => c.getBlock({ blockTag: 'finalized' }));
  return { number: r.value.number!.toString(), hash: r.value.hash!, timestamp: new Date(Number(r.value.timestamp) * 1000).toISOString(), tag: 'finalized', source: r.source };
}

/** A recorder of chain reads at the pinned block, numbering each read for the memo. */
export function chainReader(pin: Pin, prefix: string) {
  const reads: ChainRead[] = [];
  const block = BigInt(pin.number);
  let n = 0;
  const record = (what: string, contract: string, call: string, r: { value: unknown; source: string | null; error: string | null }): ChainRead => {
    const out: ChainRead = { id: `${prefix}-C${++n}`, what, contract, call, block: pin.number, value: jsonable(r.value), source: r.source, error: r.error };
    reads.push(out);
    return out;
  };
  return {
    reads,
    /** A view call at the pinned block. */
    async call(what: string, contract: `0x${string}`, sig: string, args: unknown[] = []): Promise<ChainRead> {
      const abi = parseAbi([sig]);
      const fn = (abi[0] as { name: string }).name;
      const r = await tryRead('ethereum', (c: PublicClient) => c.readContract({ address: contract, abi, functionName: fn, args, blockNumber: block } as never) as Promise<unknown>);
      return record(what, contract, `${fn}(${args.map((a) => String(a)).join(',')})`, r);
    },
    async storage(what: string, contract: `0x${string}`, slot: `0x${string}`): Promise<ChainRead> {
      const r = await tryRead('ethereum', async (c: PublicClient) => {
        const v = await c.getStorageAt({ address: contract, slot, blockNumber: block });
        return v && BigInt(v) !== 0n ? (`0x${v.slice(-40)}` as const) : null;
      });
      return record(what, contract, `getStorageAt(${slot.slice(0, 10)}…)`, r);
    },
    async code(what: string, address: `0x${string}`): Promise<ChainRead> {
      const r = await tryRead('ethereum', async (c: PublicClient) => ((await c.getBytecode({ address, blockNumber: block })) ?? '0x').length / 2 - 1);
      return record(what, address, 'getCode (bytes)', r);
    },
    /**
     * Would a holder's transfer to a fresh address go through? eth_call of
     * transfer() from the holder, at the pinned block. Nothing is signed or
     * sent: an eth_call is a read. A revert is the answer, not a failure.
     */
    async simulateTransfer(what: string, token: `0x${string}`, from: `0x${string}`, amount: bigint): Promise<ChainRead> {
      const data = encodeFunctionData({ abi: erc20, functionName: 'transfer', args: [PROBE_RECIPIENT, amount] });
      const r = await tryRead('ethereum', async (c: PublicClient) => {
        try {
          const res = await c.call({ account: from, to: token, data, blockNumber: block });
          return { wouldSucceed: true, returned: res.data ?? null, revert: null as string | null };
        } catch (err) {
          const reason = revertReason(err);
          if (reason === null) throw err; // an endpoint failure, not a revert: try the next endpoint
          return { wouldSucceed: false, returned: null, revert: reason };
        }
      });
      return record(what, token, `eth_call transfer(${PROBE_RECIPIENT}, ${amount}) from ${from}`, r);
    },
  };
}

/** The revert reason of a failed eth_call, or null when the error is not a revert (timeouts, rate limits). */
export function revertReason(err: unknown): string | null {
  const e = err as { shortMessage?: string; details?: string; cause?: { data?: Hex; shortMessage?: string; reason?: string }; walk?: (fn: (e: unknown) => boolean) => unknown };
  const text = `${e?.shortMessage ?? ''} ${e?.details ?? ''} ${(err as Error)?.message ?? ''}`;
  if (!/revert/i.test(text)) return null;
  const data = e?.cause?.data ?? (text.match(/0x08c379a0[0-9a-fA-F]+/)?.[0] as Hex | undefined);
  if (data && data.startsWith('0x08c379a0')) {
    try {
      const d = decodeErrorResult({ abi: parseAbi(['error Error(string)']), data });
      return String(d.args?.[0] ?? 'reverted');
    } catch { /* fall through */ }
  }
  if (e?.cause?.reason) return e.cause.reason;
  const m = text.match(/reverted with the following reason:\s*([^\n]+?)(?:\s{2,}|Contract Call|$)/);
  if (m) return m[1]!.trim().slice(0, 160);
  const custom = text.match(/reverted with the following signature:\s*(0x[0-9a-fA-F]{8})/);
  if (custom) return `custom error ${custom[1]}`;
  return 'reverted (no reason given)';
}

export interface AssetChainFacts {
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  supplyRaw: string | null;
  supplyWhole: number | null;
  implementation: string | null;
  proxyAdmin: string | null;
  controls: Array<{ label: string; meaning: string; read: ChainRead; profile: AddressProfile | null }>;
  holderCount: number | null;
  nav: NavRead;
}

export interface AddressProfile { address: string; codeBytes: number | null; safe: { threshold: number; owners: number } | null }
export interface NavRead { usd: number | null; updatedAt: string | null; description: string | null; read: ChainRead | null; basis: string }

async function profile(r: ReturnType<typeof chainReader>, what: string, address: string): Promise<AddressProfile> {
  const code = await r.code(`${what}: is it a contract?`, address as `0x${string}`);
  const bytes = typeof code.value === 'number' ? code.value : null;
  let safe: AddressProfile['safe'] = null;
  if (bytes && bytes > 0) {
    const th = await r.call(`${what}: Safe threshold`, address as `0x${string}`, 'function getThreshold() view returns (uint256)');
    const ow = await r.call(`${what}: Safe owners`, address as `0x${string}`, 'function getOwners() view returns (address[])');
    if (th.value !== null && Array.isArray(ow.value)) safe = { threshold: Number(th.value), owners: (ow.value as unknown[]).length };
  }
  void safeAbi;
  return { address, codeBytes: bytes, safe };
}

async function readNav(r: ReturnType<typeof chainReader>, nav: NavSource): Promise<NavRead> {
  if (nav.kind === 'fixed') return { usd: nav.value, updatedAt: null, description: null, read: null, basis: `fixed by the issuer: ${nav.basis}` };
  if (nav.kind === 'offchain') return { usd: null, updatedAt: null, description: null, read: null, basis: nav.basis };
  if (nav.fn === 'latestRoundData') {
    const round = await r.call(`NAV: ${nav.label}`, nav.address, 'function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)');
    const desc = await r.call(`NAV: ${nav.label} description`, nav.address, 'function description() view returns (string)');
    const v = Array.isArray(round.value) ? round.value : null;
    const description = typeof desc.value === 'string' ? desc.value : null;
    const descOk = !nav.expectDescription || description === nav.expectDescription;
    return {
      usd: v && descOk ? round8(Number(v[1]) / 10 ** nav.decimals) : null,
      updatedAt: v ? new Date(Number(v[3]) * 1000).toISOString() : null,
      description, read: round,
      basis: descOk ? `${nav.label} at ${nav.address} (issuer-published on chain)` : `oracle describes itself as "${description}", not "${nav.expectDescription}": not used`,
    };
  }
  const sig = nav.fn === 'getAssetPrice' ? 'function getAssetPrice(address) view returns (uint256)' : 'function getPrice() view returns (uint256)';
  const read = await r.call(`NAV: ${nav.label}`, nav.address, sig, nav.arg ? [nav.arg] : []);
  return { usd: read.value !== null ? round8(Number(read.value) / 10 ** nav.decimals) : null, updatedAt: null, description: null, read, basis: `${nav.label} at ${nav.address} (issuer-published on chain)` };
}

export async function readAsset(asset: TokenisedAsset, r: ReturnType<typeof chainReader>): Promise<AssetChainFacts> {
  const [name, symbol, decimals, supply] = [
    await r.call('token name', asset.address, 'function name() view returns (string)'),
    await r.call('token symbol', asset.address, 'function symbol() view returns (string)'),
    await r.call('token decimals', asset.address, 'function decimals() view returns (uint8)'),
    await r.call('total supply', asset.address, 'function totalSupply() view returns (uint256)'),
  ];
  const impl = await r.storage('EIP-1967 implementation slot', asset.address, EIP1967_IMPL);
  const admin = await r.storage('EIP-1967 admin slot', asset.address, EIP1967_ADMIN);
  const dec = decimals.value !== null ? Number(decimals.value) : null;
  const controls: AssetChainFacts['controls'] = [];
  for (const c of asset.controls) controls.push(await readControl(r, asset, c));
  if (typeof admin.value === 'string') controls.push({ label: 'proxy admin', meaning: 'can replace the token\'s code (upgrade)', read: admin, profile: await profile(r, 'proxy admin', admin.value) });
  let holderCount: number | null = null;
  if (asset.holderCountFn) {
    const h = await r.call('holding wallets counted by the token', asset.address, asset.holderCountFn);
    holderCount = h.value !== null ? Number(h.value) : null;
  }
  const nav = await readNav(r, asset.nav);
  return {
    name: typeof name.value === 'string' ? name.value : null,
    symbol: typeof symbol.value === 'string' ? symbol.value : null,
    decimals: dec,
    supplyRaw: supply.value !== null ? String(supply.value) : null,
    supplyWhole: supply.value !== null && dec !== null ? wholeUnits(BigInt(String(supply.value)), dec) : null,
    implementation: typeof impl.value === 'string' ? impl.value : null,
    proxyAdmin: typeof admin.value === 'string' ? admin.value : null,
    controls, holderCount, nav,
  };
}

async function readControl(r: ReturnType<typeof chainReader>, asset: TokenisedAsset, c: ControlRead): Promise<AssetChainFacts['controls'][number]> {
  if (c.sig.startsWith('__code__:')) {
    const addr = c.sig.slice(9) as `0x${string}`;
    const read = await r.code(c.label, addr);
    return { label: c.label, meaning: c.meaning, read, profile: null };
  }
  const read = await r.call(c.label, asset.address, c.sig, c.args ?? []);
  const isAddr = typeof read.value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(read.value) && read.value !== ZERO;
  const doProfile = isAddr && /owner|admin|pauser|minter|burner|authority/i.test(c.label);
  return { label: c.label, meaning: c.meaning, read, profile: doProfile ? await profile(r, c.label, read.value as string) : null };
}

/** Whole tokens from base units, exact to 6 decimal places (no float drift in the integer part). */
export function wholeUnits(raw: bigint, decimals: number): number {
  const scale = 10n ** BigInt(decimals);
  const whole = raw / scale;
  const frac = raw % scale;
  return Number(whole) + Number((frac * 1_000_000n) / scale) / 1_000_000;
}

export interface TransferActivity {
  fromBlock: string;
  toBlock: string;
  transfers: number;
  mints: number;
  burns: number;
  mintedWhole: number;
  burnedWhole: number;
  movedWhole: number;
  counterparties: number;
  /** Addresses that received the most in the window, largest first (mints included) */
  topRecipients: Array<{ address: string; receivedWhole: number }>;
  largest: { tx: string; block: string; from: string; to: string; whole: number } | null;
  source: string | null;
  error: string | null;
}

/**
 * Transfer events of every asset over [fromBlock, toBlock], in chunks the
 * public endpoints accept (they cap eth_getLogs ranges differently, from 10 to
 * 10,000 blocks: rpc-assurance/README.md). A chunk that fails is halved.
 */
export async function scanTransfers(assets: TokenisedAsset[], fromBlock: bigint, toBlock: bigint, log?: (s: string) => void): Promise<{ byAsset: Map<string, TransferActivity>; chunks: number; source: string | null; error: string | null }> {
  type L = { address: string; blockNumber: bigint; transactionHash: string; args: { from?: string; to?: string; value?: bigint } };
  const logs: L[] = [];
  let step = 2_000n;
  let start = fromBlock;
  let chunks = 0;
  let source: string | null = null;
  let error: string | null = null;
  while (start <= toBlock) {
    const end = start + step - 1n > toBlock ? toBlock : start + step - 1n;
    try {
      const r = await readAny('ethereum', (c) => c.getLogs({ address: assets.map((a) => a.address), event: TRANSFER, fromBlock: start, toBlock: end }), true);
      logs.push(...(r.value as unknown as L[]));
      source = r.source;
      chunks++;
      start = end + 1n;
    } catch (err) {
      if (step <= 100n) { error = `logs ${start}-${end}: ${short(err)}`; break; }
      step /= 2n;
      log?.(`  logs: chunk failed, trying ${step} blocks`);
    }
  }
  const byAsset = new Map<string, TransferActivity>();
  for (const a of assets) {
    const mine = logs.filter((l) => l.address.toLowerCase() === a.address.toLowerCase());
    const recv = new Map<string, bigint>();
    const parties = new Set<string>();
    let minted = 0n, burned = 0n, moved = 0n, mints = 0, burns = 0;
    let largest: (typeof mine)[number] | null = null;
    for (const l of mine) {
      const from = (l.args.from ?? ZERO).toLowerCase();
      const to = (l.args.to ?? ZERO).toLowerCase();
      const v = l.args.value ?? 0n;
      if (from === ZERO) { mints++; minted += v; } else if (to === ZERO) { burns++; burned += v; } else moved += v;
      if (from !== ZERO) parties.add(from);
      if (to !== ZERO) { parties.add(to); recv.set(to, (recv.get(to) ?? 0n) + v); }
      if (!largest || v > (largest.args.value ?? 0n)) largest = l;
    }
    const top = [...recv.entries()].sort((x, y) => (y[1] > x[1] ? 1 : y[1] < x[1] ? -1 : 0)).slice(0, 5);
    byAsset.set(a.symbol, {
      fromBlock: fromBlock.toString(), toBlock: toBlock.toString(),
      transfers: mine.length - mints - burns, mints, burns,
      mintedWhole: wholeUnits(minted, a.decimals), burnedWhole: wholeUnits(burned, a.decimals), movedWhole: wholeUnits(moved, a.decimals),
      counterparties: parties.size,
      topRecipients: top.map(([address, v]) => ({ address, receivedWhole: wholeUnits(v, a.decimals) })),
      largest: largest ? { tx: largest.transactionHash, block: largest.blockNumber.toString(), from: largest.args.from ?? ZERO, to: largest.args.to ?? ZERO, whole: wholeUnits(largest.args.value ?? 0n, a.decimals) } : null,
      source, error,
    });
  }
  return { byAsset, chunks, source, error };
}
