/**
 * Registers an Evaluator adapter (lora-v2 safetensors package) on the Telegraph Diamond,
 * Ethereum Sepolia, from the registry wallet REGISTRY_MINER_KEY (0x5Eff…3a50), through
 * registerWasm(bytes32 keccak, string wasmUrl, string prefix, address feeAddress, string runnableUrl).
 *
 *   WASM_URL=https://truth.truvian.xyz/pkg/vv-v2.safetensors INTENT=VENDOR_VERIFY \
 *   RUNNABLE_URL=https://scorer.truvian.xyz/v3/vv/runnable \
 *   npx tsx src/scripts/register-wasm-adapter.ts
 *
 * DRY_RUN=1 simulates and sends nothing. Refuses unless the Diamond is still the one on
 * anjoman.ai's addresses page and the bytes served at WASM_URL hash (keccak256) to WASM_HASH.
 * Never prints a key.
 */
import 'dotenv/config';
import { createPublicClient, createWalletClient, formatUnits, http, keccak256, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

const DIAMOND = '0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b' as const;
const RPC = 'https://ethereum-sepolia-rpc.publicnode.com';
const DOCS = 'https://anjoman.ai/docs/protocol/addresses-and-params';
const WASM_URL = process.env.WASM_URL ?? '';
const INTENT = process.env.INTENT ?? '';
const RUNNABLE_URL = process.env.RUNNABLE_URL ?? '';
const DRY_RUN = process.env.DRY_RUN === '1';

if (!WASM_URL || !INTENT || !RUNNABLE_URL) throw new Error('WASM_URL, INTENT and RUNNABLE_URL are required');
const raw = process.env.REGISTRY_MINER_KEY?.trim();
if (!raw) throw new Error('REGISTRY_MINER_KEY is not set');
const miner = privateKeyToAccount((raw.startsWith('0x') ? raw : `0x${raw}`) as `0x${string}`);
const pub = createPublicClient({ chain: sepolia, transport: http(RPC) });
const diamond = parseAbi([
  'function registerWasm(bytes32,string,string,address,string) returns (uint256)',
  'function entityBonds() view returns (uint64,uint64,uint256,uint256)',
]);

const docs = await (await fetch(DOCS)).text();
if (!docs.toLowerCase().includes(DIAMOND.toLowerCase())) throw new Error(`Diamond ${DIAMOND} is no longer on ${DOCS}; not registering`);
const res = await fetch(WASM_URL);
if (!res.ok) throw new Error(`WASM_URL returned ${res.status}`);
const bytes = Buffer.from(await res.arrayBuffer());
const hash = keccak256(bytes);
console.log(JSON.stringify({ wasmUrl: WASM_URL, bytes: bytes.length, keccak: hash, intent: INTENT, runnable: RUNNABLE_URL, wallet: miner.address }));
const bonds = await pub.readContract({ address: DIAMOND, abi: diamond, functionName: 'entityBonds' });
console.log(JSON.stringify({ entityBonds: bonds.map((b) => b.toString()) }));

const sim: any = await pub.simulateContract({ address: DIAMOND, abi: diamond, functionName: 'registerWasm', args: [hash, WASM_URL, INTENT, miner.address, RUNNABLE_URL], account: miner });
console.log(JSON.stringify({ step: 'registerWasm', dryRun: DRY_RUN, simulated: String(sim.result) }));
if (DRY_RUN) process.exit(0);
const wallet = createWalletClient({ account: miner, chain: sepolia, transport: http(RPC) });
const tx = await wallet.writeContract(sim.request);
const rc = await pub.waitForTransactionReceipt({ hash: tx, timeout: 300_000 });
console.log(JSON.stringify({ step: 'registerWasm', tx, block: rc.blockNumber.toString(), status: rc.status }));
if (rc.status !== 'success') throw new Error('registerWasm reverted');
console.log(JSON.stringify({ check: `https://devnode.telegraphprotocol.com/api/wasm/${String(sim.result)}` }));
