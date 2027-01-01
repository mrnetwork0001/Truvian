/**
 * Registers the Truvian Registry miner (telegraph/truvian-registry-miner.yaml) on the Telegraph
 * Diamond, Ethereum Sepolia, from its own wallet REGISTRY_MINER_KEY (0x5Eff…3a50).
 *
 *   PHASE=prep     npx tsx src/scripts/register-registry-miner.ts
 *     Sends gas ETH from NVIDIA_MINER_KEY (0x72E0…db63) to the registry wallet if it holds less
 *     than 0.01 ETH, mints test USDC to the registry wallet and approves the Diamond for it.
 *   PHASE=register npx tsx src/scripts/register-registry-miner.ts
 *     Refuses to run unless the Diamond is still the one on anjoman.ai's addresses page and the
 *     YAML served at YAML_URL hashes to the local file; then simulates and sends registerMiner.
 * Other miners from the same wallet: YAML_FILE=telegraph/<file>.yaml INTENTS=A,B (comma-separated).
 * DRY_RUN=1 simulates every call and sends nothing.
 *
 * Every transaction is simulated before it is sent. Never prints a key.
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, formatEther, http, parseAbi, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

const DIAMOND = '0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b' as const;
const USDC = '0xcc194e1a843B658526D0D5C431f670028582Ae17' as const;
const RPC = 'https://ethereum-sepolia-rpc.publicnode.com';
const DOCS = 'https://anjoman.ai/docs/protocol/addresses-and-params';
const YAML_FILE = process.env.YAML_FILE ?? 'telegraph/truvian-registry-miner.yaml';
const INTENTS = (process.env.INTENTS ?? 'CORPORATE_REGISTRY_LOOKUP_GENERAL,VENDOR_VERIFY_GENERAL').split(',').map((s) => s.trim()).filter(Boolean);
const DRY_RUN = process.env.DRY_RUN === '1';
const MIN_PRICE = 10_000n; // $0.01, the protocol floor
const USDC_AMOUNT = BigInt(process.env.USDC_AMOUNT ?? "2000000"); // default 2 test USDC
const GAS_FLOOR = parseEther('0.01');
const GAS_TOPUP = parseEther('0.02');

function account(name: string) {
  const raw = process.env[name]?.trim();
  if (!raw) throw new Error(`${name} is not set`);
  return privateKeyToAccount((raw.startsWith('0x') ? raw : `0x${raw}`) as `0x${string}`);
}

const miner = account('REGISTRY_MINER_KEY');
const pub = createPublicClient({ chain: sepolia, transport: http(RPC) });
const erc20 = parseAbi([
  'function mint(address,uint256)',
  'function approve(address,uint256) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
]);
const diamond = parseAbi([
  'function registerMiner(string,bytes32,address,uint256,string[]) returns (uint256)',
  'function quoteMinerBond(uint256) view returns (uint256)',
]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function send(label: string, from: ReturnType<typeof account>, req: any) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sim: any = await pub.simulateContract({ ...req, account: from });
  if (DRY_RUN) {
    console.log(JSON.stringify({ step: label, dryRun: true, result: sim.result === undefined ? null : String(sim.result) }));
    return sim.result;
  }
  const wallet = createWalletClient({ account: from, chain: sepolia, transport: http(RPC) });
  const hash = await wallet.writeContract(sim.request);
  const rc = await pub.waitForTransactionReceipt({ hash, timeout: 300_000 });
  console.log(JSON.stringify({ step: label, hash, block: rc.blockNumber.toString(), status: rc.status }));
  if (rc.status !== 'success') throw new Error(`${label} reverted`);
  if (label === 'registerMiner') {
    // The simulated id is a prediction: another registration mined first takes it (23 Dec: predicted 7055, got 7056).
    // The Diamond's registration events carry the real id as their first indexed topic.
    const log = rc.logs.find((l) => l.address.toLowerCase() === DIAMOND.toLowerCase() && l.topics.length > 1);
    if (!log?.topics[1]) throw new Error('registerMiner succeeded but no Diamond event carried the registration id: read it from the receipt');
    const real = BigInt(log.topics[1]);
    if (sim.result !== undefined && real !== BigInt(sim.result)) console.log(JSON.stringify({ note: `simulation predicted ${String(sim.result)}; the receipt says ${real}` }));
    return real;
  }
  return sim.result;
}

async function state() {
  const [eth, usdc, allowance, bond] = await Promise.all([
    pub.getBalance({ address: miner.address }),
    pub.readContract({ address: USDC, abi: erc20, functionName: 'balanceOf', args: [miner.address] }),
    pub.readContract({ address: USDC, abi: erc20, functionName: 'allowance', args: [miner.address, DIAMOND] }),
    pub.readContract({ address: DIAMOND, abi: diamond, functionName: 'quoteMinerBond', args: [BigInt(INTENTS.length)] }),
  ]);
  return { eth, usdc, allowance, bond };
}

function show(s: Awaited<ReturnType<typeof state>>) {
  return { wallet: miner.address, eth: formatEther(s.eth), usdc: Number(s.usdc) / 1e6, allowance: Number(s.allowance) / 1e6, bond: Number(s.bond) / 1e6 };
}

const phase = process.env.PHASE;
const before = await state();
console.log(JSON.stringify({ phase, before: show(before) }));

if (phase === 'prep') {
  if (before.eth < GAS_FLOOR && !DRY_RUN) {
    const funder = account('NVIDIA_MINER_KEY');
    const wallet = createWalletClient({ account: funder, chain: sepolia, transport: http(RPC) });
    const hash = await wallet.sendTransaction({ to: miner.address, value: GAS_TOPUP });
    const rc = await pub.waitForTransactionReceipt({ hash, timeout: 300_000 });
    console.log(JSON.stringify({ step: 'fund-gas', from: funder.address, hash, block: rc.blockNumber.toString(), status: rc.status }));
    if (rc.status !== 'success') throw new Error('gas transfer failed');
  }
  if (before.usdc < USDC_AMOUNT) {
    await send('mint', miner, { address: USDC, abi: erc20, functionName: 'mint', args: [miner.address, USDC_AMOUNT] });
  }
  if (before.allowance < before.bond) {
    await send('approve', miner, { address: USDC, abi: erc20, functionName: 'approve', args: [DIAMOND, USDC_AMOUNT] });
  }
} else if (phase === 'register') {
  const url = process.env.YAML_URL;
  if (!url) throw new Error('YAML_URL is not set');
  const docs = await (await fetch(DOCS)).text();
  if (!docs.toLowerCase().includes(DIAMOND.toLowerCase())) throw new Error(`Diamond ${DIAMOND} is no longer on ${DOCS}; not registering`);
  const local = createHash('sha256').update(readFileSync(YAML_FILE)).digest('hex');
  const servedRes = await fetch(url);
  if (!servedRes.ok) throw new Error(`YAML_URL returned ${servedRes.status}`);
  const served = createHash('sha256').update(Buffer.from(await servedRes.arrayBuffer())).digest('hex');
  if (served !== local) throw new Error(`served YAML hashes to ${served}, local file to ${local}`);
  if (before.allowance < before.bond || before.usdc < before.bond) throw new Error('bond not covered; run PHASE=prep first');
  const id = await send('registerMiner', miner, {
    address: DIAMOND,
    abi: diamond,
    functionName: 'registerMiner',
    args: [url, `0x${local}`, miner.address, MIN_PRICE, INTENTS],
  });
  console.log(JSON.stringify({ registrationId: String(id), check: `https://devnode.telegraphprotocol.com/api/miners/${String(id)}` }));
} else {
  throw new Error('set PHASE=prep or PHASE=register');
}

console.log(JSON.stringify({ after: show(await state()) }));
