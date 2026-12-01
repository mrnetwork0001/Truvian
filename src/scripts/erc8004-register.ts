/**
 * Registers Truvian in the ERC-8004 identity registry on Ethereum Sepolia (use case #50):
 * register(agentURI) with agentURI = https://truvian.xyz/agent-registration.json, from the
 * wallet in NVIDIA_MINER_KEY (0x72E0…db63, the wallet chosen for new registrations).
 *   npx tsx src/scripts/erc8004-register.ts          simulate only
 *   SEND=1 npx tsx src/scripts/erc8004-register.ts   simulate, then send and wait for the receipt
 * Never prints the key.
 */
import 'dotenv/config';
import { createPublicClient, createWalletClient, decodeEventLog, http, parseAbi, formatEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

const REGISTRY = '0x8004A818BFB912233c491871b3d84c89A494BD9e' as const;
const AGENT_URI = 'https://truvian.xyz/agent-registration.json';
const RPC = 'https://ethereum-sepolia-rpc.publicnode.com';
const abi = parseAbi([
  'function register(string agentURI) returns (uint256)',
  'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)',
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
]);

const raw = process.env.NVIDIA_MINER_KEY?.trim();
if (!raw) throw new Error('NVIDIA_MINER_KEY is not set');
const account = privateKeyToAccount((raw.startsWith('0x') ? raw : `0x${raw}`) as `0x${string}`);
const pub = createPublicClient({ chain: sepolia, transport: http(RPC) });

const file = (await (await fetch(AGENT_URI)).json()) as { type?: string };
if (file?.type !== 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1') throw new Error('hosted registration file is not served correctly');
const bal = await pub.getBalance({ address: account.address });
const sim = await pub.simulateContract({ address: REGISTRY, abi, functionName: 'register', args: [AGENT_URI], account });
const gas = await pub.estimateContractGas({ address: REGISTRY, abi, functionName: 'register', args: [AGENT_URI], account });
const price = await pub.getGasPrice();
console.log(JSON.stringify({ from: account.address, balanceEth: formatEther(bal), wouldMintAgentId: sim.result.toString(), gas: gas.toString(), estCostEth: formatEther(gas * price) }));
if (process.env.SEND !== '1') process.exit(0);

const wallet = createWalletClient({ account, chain: sepolia, transport: http(RPC) });
const hash = await wallet.writeContract(sim.request);
console.log(JSON.stringify({ sent: hash }));
const rc = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
let agentId: string | null = null;
for (const log of rc.logs) {
  if (log.address.toLowerCase() !== REGISTRY.toLowerCase()) continue;
  try {
    const ev = decodeEventLog({ abi, data: log.data, topics: log.topics });
    if (ev.eventName === 'Registered') agentId = (ev.args as { agentId: bigint }).agentId.toString();
    if (!agentId && ev.eventName === 'Transfer') agentId = (ev.args as { tokenId: bigint }).tokenId.toString();
  } catch {}
}
const blk = await pub.getBlock({ blockNumber: rc.blockNumber });
console.log(JSON.stringify({ status: rc.status, hash, block: rc.blockNumber.toString(), time: new Date(Number(blk.timestamp) * 1000).toISOString(), agentId, gasUsed: rc.gasUsed.toString(), registry: REGISTRY, agentRegistry: `eip155:11155111:${REGISTRY}` }));
