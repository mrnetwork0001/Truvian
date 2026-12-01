/**
 * What it costs, and how long it takes to be final, to settle a USDC payment
 * on Ethereum L1, Base, OP Mainnet and Arbitrum One (Ethereum use case #54;
 * the treasury report #51 uses the same figures).
 *
 * Read directly from each chain, per run:
 *  - gas for a USDC transfer(): eth_estimateGas of transfer(<fresh address>, 1 USDC)
 *    from an address that holds USDC (Aave's aUSDC on that chain). The
 *    recipient is a random address made for the run and checked to hold no
 *    USDC, so the estimate is the dearer case (a new storage slot). (The first
 *    run, 30 Nov 23:26, sent the estimate to 0x1111…1111, which already holds
 *    USDC on all four chains: an existing-holder figure.)
 *  - the gas price (eth_gasPrice) and, on the two OP-stack chains, the L1 data
 *    fee bound from the GasPriceOracle predeploy (getL1FeeUpperBound): a Base
 *    or OP receipt's cost is gasUsed x effectiveGasPrice + l1Fee;
 *  - the latest and the `finalized` block, whose timestamps give how far
 *    finality runs behind the tip right now;
 *  - ETH/USD from Chainlink on Ethereum.
 * Telegraph's GAS_PRICE answers are bought for the same chains and compared
 * with eth_gasPrice. The cost uses the chain's own figure.
 */
import { randomBytes } from 'node:crypto';
import { encodeFunctionData, getAddress, parseAbi, type PublicClient } from 'viem';
import { agreement, num, type Agreement, type Bought, type Buyer } from '../treasury/buyer.js';
import { tryRead, type EvmChain } from '../treasury/rpc.js';

export const USDC: Record<EvmChain, `0x${string}`> = {
  ethereum: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  base: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  optimism: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
  arbitrum: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
};
/** Aave v3 aUSDC on each chain (getReserveData(USDC).aTokenAddress, read 30 Nov 2026): it holds USDC, so a transfer from it estimates. */
const USDC_HOLDER: Record<EvmChain, `0x${string}`> = {
  ethereum: '0x98C23E9d8f34FEFb1B7BD6a91B7FF122F4e16F5c',
  base: '0x4e65fE4DbA92790696d040ac24Aa414708F5c0AB',
  optimism: '0x38d693cE1dF5AaDF7bC62595A37D667aD57922e5',
  arbitrum: '0x724dc807b04555b71ed48a6896b6F41593b8C637',
};
export const CHAINLINK_ETH_USD = '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419' as const;
const GAS_ORACLE = '0x420000000000000000000000000000000000000F' as const;
/** Unsigned RLP size of an EIP-1559 USDC transfer() (about 112 bytes); the oracle adds the signature. */
const UNSIGNED_TX_BYTES = 112n;
export const SETTLE_CHAINS: EvmChain[] = ['ethereum', 'base', 'optimism', 'arbitrum'];
export const OP_STACK: ReadonlySet<EvmChain> = new Set(['base', 'optimism']);

const erc20 = parseAbi(['function transfer(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)']);
/** A recipient made for this run: no one holds its key, and the run checks it holds no USDC. */
export const NEW_HOLDER = getAddress(`0x${randomBytes(20).toString('hex')}`);
const oracle = parseAbi(['function getL1FeeUpperBound(uint256) view returns (uint256)']);
const feed = parseAbi(['function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)', 'function description() view returns (string)']);

export interface ChainCost {
  chain: EvmChain;
  usdc: string;
  /** The fresh recipient the transfer was estimated to (holds no USDC) */
  estimatedTo: string;
  gasUnits: number | null;
  gasPriceGwei: number | null;
  l1FeeWei: string | null;
  /** (gas x gasPrice + l1Fee) in ETH and USD */
  costEth: number | null;
  costUsd: number | null;
  latest: { number: string; time: string } | null;
  finalized: { number: string; time: string } | null;
  /** How far the finalized block runs behind the tip, in seconds */
  finalityLagSec: number | null;
  telegraph: Agreement & { key: string };
  sources: string[];
  errors: string[];
}

/** Cost of one transfer in ETH. Pure. */
export function transferCostEth(gasUnits: number, gasPriceWei: bigint, l1FeeWei: bigint): number {
  return Number(BigInt(gasUnits) * gasPriceWei + l1FeeWei) / 1e18;
}

/** Gas price agreement: answers swing with the block, so 50% or 0.01 gwei either way. Pure. */
export function gasAgreement(answeredGwei: number | null, chainGwei: number | null): Agreement {
  return agreement(answeredGwei, chainGwei, 50, 0.01);
}

export async function readEthUsd(): Promise<{ value: number | null; updatedAt: string | null; source: string | null; error: string | null }> {
  const r = await tryRead('ethereum', async (c) => {
    const [desc, round] = await Promise.all([
      c.readContract({ address: CHAINLINK_ETH_USD, abi: feed, functionName: 'description' }),
      c.readContract({ address: CHAINLINK_ETH_USD, abi: feed, functionName: 'latestRoundData' }),
    ]);
    if (desc !== 'ETH / USD') throw new Error(`feed describes itself as ${desc}`);
    return { value: Number(round[1]) / 1e8, updatedAt: new Date(Number(round[3]) * 1000).toISOString() };
  });
  return { value: r.value?.value ?? null, updatedAt: r.value?.updatedAt ?? null, source: r.source, error: r.error };
}

export async function readChainCost(chain: EvmChain, ethUsd: number | null, gasAnswer: Bought | null): Promise<ChainCost> {
  const errors: string[] = [];
  const sources: string[] = [];
  const keep = <T>(r: { value: T | null; source: string | null; error: string | null }, what: string): T | null => {
    if (r.source) sources.push(`${what}: ${r.source}`);
    if (r.error) errors.push(`${what}: ${r.error}`);
    return r.value;
  };
  const data = encodeFunctionData({ abi: erc20, functionName: 'transfer', args: [NEW_HOLDER, 1_000_000n] });
  const [gas, price, blocks, l1] = await Promise.all([
    tryRead(chain, async (c: PublicClient) => {
      const held = await c.readContract({ address: USDC[chain], abi: erc20, functionName: 'balanceOf', args: [NEW_HOLDER] });
      if (held !== 0n) throw new Error(`the fresh recipient ${NEW_HOLDER} holds USDC`);
      return c.estimateGas({ account: USDC_HOLDER[chain], to: USDC[chain], data });
    }),
    tryRead(chain, (c: PublicClient) => c.getGasPrice()),
    tryRead(chain, async (c: PublicClient) => {
      const [l, f] = await Promise.all([c.getBlock({ blockTag: 'latest' }), c.getBlock({ blockTag: 'finalized' })]);
      return { l, f };
    }),
    OP_STACK.has(chain) ? tryRead(chain, (c: PublicClient) => c.readContract({ address: GAS_ORACLE, abi: oracle, functionName: 'getL1FeeUpperBound', args: [UNSIGNED_TX_BYTES] })) : Promise.resolve({ value: 0n, source: null, error: null }),
  ]);
  const gasUnits = keep(gas, 'estimateGas');
  const gasPrice = keep(price, 'gasPrice');
  const b = keep(blocks, 'blocks');
  const l1Fee = keep(l1, 'l1Fee');
  const costEth = gasUnits !== null && gasPrice !== null && l1Fee !== null ? transferCostEth(Number(gasUnits), gasPrice, l1Fee) : null;
  const gasPriceGwei = gasPrice !== null ? Number(gasPrice) / 1e9 : null;
  const answered = gasAnswer?.ok ? num(gasAnswer.fields, 'gas_price_gwei') : null;
  return {
    chain, usdc: USDC[chain], estimatedTo: NEW_HOLDER,
    gasUnits: gasUnits !== null ? Number(gasUnits) : null, gasPriceGwei,
    l1FeeWei: l1Fee !== null ? l1Fee.toString() : null,
    costEth, costUsd: costEth !== null && ethUsd !== null ? costEth * ethUsd : null,
    latest: b ? { number: b.l.number.toString(), time: new Date(Number(b.l.timestamp) * 1000).toISOString() } : null,
    finalized: b ? { number: b.f.number.toString(), time: new Date(Number(b.f.timestamp) * 1000).toISOString() } : null,
    finalityLagSec: b ? Number(b.l.timestamp - b.f.timestamp) : null,
    telegraph: { key: `gas-${chain}`, ...gasAgreement(answered, gasPriceGwei) },
    sources, errors,
  };
}

/** Buy the gas answers and read every chain's cost. */
export async function settlementCosts(buyer: Buyer, chains: EvmChain[], ethUsd: number | null): Promise<ChainCost[]> {
  const answers = await Promise.all(chains.map((ch) => buyer.ask(`gas-${ch}`, `Gas price on ${ch}`, 'GAS_PRICE_GENERAL', { chain: ch }, `What is the current gas price on ${ch}?`)));
  return Promise.all(chains.map((ch, i) => readChainCost(ch, ethUsd, answers[i]!)));
}
