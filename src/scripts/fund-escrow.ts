/**
 * Tops up Shield's Telegraph escrow on Ethereum Sepolia with test USDC, from the wallet in
 * NVIDIA_MINER_KEY (0x72E0…db63): mint test USDC to that wallet, approve the Diamond, then
 * depositUSDCFor(<Shield's escrow account>, amount). Each step is simulated before it is sent.
 *   AMOUNT_USD=20 npx tsx src/scripts/fund-escrow.ts
 * Never prints the key.
 */
import 'dotenv/config';
import { createPublicClient, createWalletClient, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

const DIAMOND = '0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b' as const;
const USDC = '0xcc194e1a843B658526D0D5C431f670028582Ae17' as const;
const ESCROW = '0x29476125898638c8634a97fdca8994530e8c9055' as const;
const RPC = 'https://ethereum-sepolia-rpc.publicnode.com';
const amount = BigInt(Math.round(Number(process.env.AMOUNT_USD ?? '20') * 1e6));
const raw = process.env.NVIDIA_MINER_KEY?.trim();
if (!raw) throw new Error('NVIDIA_MINER_KEY is not set');
const account = privateKeyToAccount((raw.startsWith('0x') ? raw : `0x${raw}`) as `0x${string}`);
const pub = createPublicClient({ chain: sepolia, transport: http(RPC) });
const wallet = createWalletClient({ account, chain: sepolia, transport: http(RPC) });
const erc20 = parseAbi(['function mint(address,uint256)', 'function approve(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)']);
const diamond = parseAbi(['function depositUSDCFor(address,uint256)']);
const ledger = async () => (await (await fetch(`https://devnode.telegraphprotocol.com/v1/ledger/account/${ESCROW}`)).json()) as Record<string, unknown>;

console.log(JSON.stringify({ from: account.address, amountUsd: Number(amount) / 1e6, escrowBefore: await ledger() }));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function step(label: string, req: any) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sim: any = await pub.simulateContract({ ...req, account });
  const hash = await wallet.writeContract(sim.request);
  const rc = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
  console.log(JSON.stringify({ step: label, hash, block: rc.blockNumber.toString(), status: rc.status }));
  if (rc.status !== 'success') throw new Error(`${label} reverted`);
}
await step('mint', { address: USDC, abi: erc20, functionName: 'mint', args: [account.address, amount] });
await step('approve', { address: USDC, abi: erc20, functionName: 'approve', args: [DIAMOND, amount] });
await step('depositUSDCFor', { address: DIAMOND, abi: diamond, functionName: 'depositUSDCFor', args: [ESCROW, amount] });
await new Promise((r) => setTimeout(r, 8000));
console.log(JSON.stringify({ escrowAfter: await ledger() }));
