/** Read-only: each ACP agent wallet's USDC and ETH on the configured chain. `npx tsx src/balances.ts` */
import { createPublicClient, erc20Abi, formatUnits, http } from 'viem';
import { chain, network, type Role } from './config.js';

const USDC: Record<string, `0x${string}`> = { mainnet: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', testnet: '0x036CbD53842c5426634e7929541eC2318f3dCF7e' };

export async function usdcBalance(address: `0x${string}`): Promise<number> {
  const client = createPublicClient({ chain: chain(), transport: http() });
  const raw = await client.readContract({ address: USDC[network()]!, abi: erc20Abi, functionName: 'balanceOf', args: [address] });
  return Number(formatUnits(raw, 6));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const client = createPublicClient({ chain: chain(), transport: http() });
  for (const role of ['TRUVIAN', 'BUYER', 'DEMO_PROVIDER'] as Role[]) {
    const a = process.env[`ACP_${role}_WALLET_ADDRESS`]?.trim() as `0x${string}` | undefined;
    if (!a) { console.log(role, 'not configured'); continue; }
    const [u, e] = await Promise.all([usdcBalance(a), client.getBalance({ address: a })]);
    console.log(role.padEnd(14), a, 'USDC', u.toFixed(6), 'ETH', formatUnits(e, 18));
  }
}
