/**
 * Check a bought answer against the chain before acting on it.
 *
 * A miner's answer is a claim. Where the fact lives on a chain, the watch
 * agent reads it there too and accepts the answer only if the two agree
 * within a tolerance. Checked on 2026-11-29, these caught two wrong answers
 * among the first eight bought: a TVL "for aave" that was another protocol's
 * figure, and an "Ethereum" USDC supply that was the all-chain total.
 */
import { createPublicClient, http, parseAbi } from 'viem';
import { mainnet } from 'viem/chains';

const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as const;
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as const;

export type CheckSpec =
  | { method: 'erc20-total-supply'; token: `0x${string}`; decimals: number; tolerancePct: number }
  | { method: 'univ3-usdc-weth-price'; pool: `0x${string}`; tolerancePct: number }
  | { method: 'univ3-usdc-weth-liquidity'; pool: `0x${string}`; tolerancePct: number }
  | { method: 'answer-names-subject'; field: string; subject: string };

export interface CheckResult {
  method: string;
  /** What the chain says, where the check reads a number */
  chainValue: number | null;
  deviationPct: number | null;
  /** agrees: accept; disagrees: reject the answer; unchecked: the chain could not be read */
  status: 'agrees' | 'disagrees' | 'unchecked';
  note: string;
  source: string | null;
}

const erc20 = parseAbi(['function totalSupply() view returns (uint256)', 'function balanceOf(address) view returns (uint256)']);
const pool = parseAbi(['function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, uint8, bool)']);

export function createChainChecker(rpcUrl = process.env.ETHEREUM_RPC_URL ?? 'https://ethereum-rpc.publicnode.com') {
  const client = createPublicClient({ chain: mainnet, transport: http(rpcUrl) });

  /** ETH in USD from the pool's sqrtPrice (token0 USDC 6 decimals, token1 WETH 18). */
  const ethUsd = async (p: `0x${string}`): Promise<number> => {
    const [sqrt] = await client.readContract({ address: p, abi: pool, functionName: 'slot0' });
    const ratio = (Number(sqrt) / 2 ** 96) ** 2; // raw WETH per raw USDC
    return 1 / (ratio * 1e-12);
  };

  const compare = (method: string, answer: number, chain: number, tol: number, source: string): CheckResult => {
    const dev = chain === 0 ? Infinity : ((answer - chain) / chain) * 100;
    const agrees = Math.abs(dev) <= tol;
    return {
      method, chainValue: chain, deviationPct: Number(dev.toFixed(3)), status: agrees ? 'agrees' : 'disagrees', source,
      note: agrees ? `agrees with the chain within ${tol}%` : `differs from the chain by ${dev.toFixed(1)}% (tolerance ${tol}%)`,
    };
  };

  return async function check(spec: CheckSpec, answer: number | null, fields: Record<string, unknown> | null): Promise<CheckResult> {
    if (spec.method === 'answer-names-subject') {
      const named = String(fields?.[spec.field] ?? '');
      const agrees = named.toLowerCase().includes(spec.subject.toLowerCase());
      return { method: spec.method, chainValue: null, deviationPct: null, status: agrees ? 'agrees' : 'disagrees', source: null, note: agrees ? `answer is for ${named}` : `asked about ${spec.subject}, but the answer is for "${named || 'nothing named'}"` };
    }
    if (answer === null) return { method: spec.method, chainValue: null, deviationPct: null, status: 'unchecked', source: null, note: 'no answer to check' };
    try {
      if (spec.method === 'erc20-total-supply') {
        const raw = await client.readContract({ address: spec.token, abi: erc20, functionName: 'totalSupply' });
        return compare(spec.method, answer, Number(raw) / 10 ** spec.decimals, spec.tolerancePct, `totalSupply() of ${spec.token} on Ethereum`);
      }
      if (spec.method === 'univ3-usdc-weth-price') {
        return compare(spec.method, answer, await ethUsd(spec.pool), spec.tolerancePct, `slot0() of Uniswap v3 pool ${spec.pool}`);
      }
      const [u, w, px] = await Promise.all([
        client.readContract({ address: USDC, abi: erc20, functionName: 'balanceOf', args: [spec.pool] }),
        client.readContract({ address: WETH, abi: erc20, functionName: 'balanceOf', args: [spec.pool] }),
        ethUsd(spec.pool),
      ]);
      const usd = Number(u) / 1e6 + (Number(w) / 1e18) * px;
      return compare(spec.method, answer, usd, spec.tolerancePct, `USDC and WETH balanceOf(${spec.pool}) at the pool's price`);
    } catch (err) {
      // An unreadable chain is not a disagreement: the answer stays unchecked, and says so.
      return { method: spec.method, chainValue: null, deviationPct: null, status: 'unchecked', source: null, note: `chain read failed: ${err instanceof Error ? err.message.slice(0, 120) : String(err)}` };
    }
  };
}
