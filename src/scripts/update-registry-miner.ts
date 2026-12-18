/**
 * Updates a miner registration on the Telegraph Diamond (Ethereum Sepolia) in place with
 * updateMiner(uint256,string,bytes32,address,uint256,string[]), from its own wallet
 * REGISTRY_MINER_KEY (0x5Eff…3a50). The registration id stays the same. Used to resubmit a
 * registration that failed validation after the miner was fixed (telegraph-docs
 * miners/miner-validation.md: "Fix the miner, then send updateMiner").
 *
 *   ID=6480 YAML_FILE=telegraph/truvian-macro-miner.yaml INTENTS=MACRO_ECONOMIC_INDICATOR_GENERAL \
 *   YAML_URL=https://truth.truvian.xyz/macro/yaml/<file>-<sha256>.yaml \
 *   npx tsx src/scripts/update-registry-miner.ts
 *
 * DRY_RUN=1 simulates and sends nothing. Refuses unless the Diamond is still the one on
 * anjoman.ai's addresses page, the YAML served at YAML_URL hashes to the local file, and the
 * registration belongs to this wallet. Never prints a key.
 */
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

const DIAMOND = '0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b' as const;
const RPC = 'https://ethereum-sepolia-rpc.publicnode.com';
const DOCS = 'https://anjoman.ai/docs/protocol/addresses-and-params';
const ID = BigInt(process.env.ID ?? '');
const YAML_FILE = process.env.YAML_FILE ?? 'telegraph/truvian-registry-miner.yaml';
const INTENTS = (process.env.INTENTS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const DRY_RUN = process.env.DRY_RUN === '1';
const MIN_PRICE = 10_000n; // $0.01, the protocol floor

const raw = process.env.REGISTRY_MINER_KEY?.trim();
if (!raw) throw new Error('REGISTRY_MINER_KEY is not set');
const miner = privateKeyToAccount((raw.startsWith('0x') ? raw : `0x${raw}`) as `0x${string}`);
const pub = createPublicClient({ chain: sepolia, transport: http(RPC) });
const diamond = parseAbi([
  'function updateMiner(uint256,string,bytes32,address,uint256,string[]) returns (uint256)',
  'function minerOwner(uint256) view returns (address)',
  'function quoteMinerBond(uint256) view returns (uint256)',
]);

const url = process.env.YAML_URL;
if (!url) throw new Error('YAML_URL is not set');
if (!INTENTS.length) throw new Error('INTENTS is not set');

const docs = await (await fetch(DOCS)).text();
if (!docs.toLowerCase().includes(DIAMOND.toLowerCase())) throw new Error(`Diamond ${DIAMOND} is no longer on ${DOCS}; not updating`);
const local = createHash('sha256').update(readFileSync(YAML_FILE)).digest('hex');
const servedRes = await fetch(url);
if (!servedRes.ok) throw new Error(`YAML_URL returned ${servedRes.status}`);
const served = createHash('sha256').update(Buffer.from(await servedRes.arrayBuffer())).digest('hex');
if (served !== local) throw new Error(`served YAML hashes to ${served}, local file to ${local}`);

let owner: string | null = null;
try { owner = await pub.readContract({ address: DIAMOND, abi: diamond, functionName: 'minerOwner', args: [ID] }); } catch { /* older facet: checked by simulation below */ }
if (owner && owner.toLowerCase() !== miner.address.toLowerCase()) throw new Error(`registration ${ID} belongs to ${owner}, not ${miner.address}`);
const bond = await pub.readContract({ address: DIAMOND, abi: diamond, functionName: 'quoteMinerBond', args: [BigInt(INTENTS.length)] });

const sim: any = await pub.simulateContract({ address: DIAMOND, abi: diamond, functionName: 'updateMiner', args: [ID, url, `0x${local}`, miner.address, MIN_PRICE, INTENTS], account: miner });
console.log(JSON.stringify({ step: 'updateMiner', id: String(ID), yamlHash: local, intents: INTENTS, bond: Number(bond) / 1e6, dryRun: DRY_RUN, simulated: String(sim.result) }));
if (DRY_RUN) process.exit(0);
const wallet = createWalletClient({ account: miner, chain: sepolia, transport: http(RPC) });
const hash = await wallet.writeContract(sim.request);
const rc = await pub.waitForTransactionReceipt({ hash, timeout: 300_000 });
console.log(JSON.stringify({ step: 'updateMiner', hash, block: rc.blockNumber.toString(), status: rc.status }));
if (rc.status !== 'success') throw new Error('updateMiner reverted');
console.log(JSON.stringify({ check: `https://devnode.telegraphprotocol.com/api/miners/${String(ID)}/validation` }));
