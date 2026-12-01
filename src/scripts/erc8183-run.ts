/**
 * Send the ERC-8183 reject jobs prepared by erc8183-plan.ts to Base Sepolia
 * (Ethereum use case #53). NOT RUN YET: it signs real transactions and needs
 * the user's approval first.
 *
 *   npx tsx src/scripts/erc8183-run.ts agentic-commerce/plan/<time>.json           # prints what it would send, sends nothing
 *   npx tsx src/scripts/erc8183-run.ts agentic-commerce/plan/<time>.json --send    # sends (after approval)
 *
 * It replays the plan's steps in order with the three keys the plan names
 * (ACCEPTOR_SELLER_KEY = buyer, TELEGRAPH_PAYER_KEY = demo provider,
 * SHIELD_MEMO_KEY = Truvian's evaluator), using the job ids the contract
 * actually assigns (read from JobCreated), not the ones the fork predicted.
 * Each step is simulated (eth_call) right before it is sent, and the run
 * stops at the first failure. Every transaction hash goes to
 * agentic-commerce/runs/<time>.json.
 */
import 'dotenv/config';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPublicClient, createWalletClient, decodeEventLog, http, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';
import { BASE_SEPOLIA_RPC, ERC20_ABI, ERC8183_ABI, EXPLORER, JOB_CONTRACT, JOB_TOKEN, STATUS } from '../agentCommerce/erc8183.js';

const file = process.argv[2];
const send = process.argv.includes('--send');
if (!file) throw new Error('usage: erc8183-run.ts <plan.json> [--send]');
const { plan } = JSON.parse(readFileSync(file, 'utf8')) as { plan: { steps: Array<{ n: number; job: string; role: string; from: Address; to: Address; fn: string; args: unknown[]; value?: string }>; wallets: Record<string, { address: Address; keyInEnv: string }> } };

for (const s of plan.steps) console.error(`  #${s.n} ${s.job} ${s.role} ${s.from} -> ${s.fn}(${s.fn === 'createJob' ? '…' : s.args.join(', ')})${s.value ? ` value ${s.value} wei` : ''}`);
if (!send) {
  console.error('not sent: add --send to send these transactions to Base Sepolia (needs the user\'s approval)');
  process.exit(0);
}

const roleKey: Record<string, string> = { client: plan.wallets.client!.keyInEnv, provider: plan.wallets.provider!.keyInEnv, 'provider-funds-evaluator': plan.wallets.provider!.keyInEnv, evaluator: plan.wallets.evaluator!.keyInEnv };
const accountFor = (role: string, expected: Address) => {
  const raw = process.env[roleKey[role] ?? '']?.trim();
  if (!raw) throw new Error(`${roleKey[role]} is not set`);
  const a = privateKeyToAccount((raw.startsWith('0x') ? raw : `0x${raw}`) as Hex);
  if (a.address.toLowerCase() !== expected.toLowerCase()) throw new Error(`${roleKey[role]} is ${a.address}, the plan expects ${expected}`);
  return a;
};
const pub = createPublicClient({ chain: baseSepolia, transport: http(BASE_SEPOLIA_RPC) });
const startedAt = new Date().toISOString();
const sent: Array<{ n: number; job: string; fn: string; hash: Hex; url: string; status: string; events: string[] }> = [];
const jobIds = new Map<string, bigint>();
const out = () => {
  const dir = resolve('agentic-commerce/runs');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${startedAt.replace(/[:.]/g, '-')}.json`), JSON.stringify({ plan: file, startedAt, network: 'Base Sepolia (84532)', contract: JOB_CONTRACT, sent, jobs: Object.fromEntries([...jobIds].map(([k, v]) => [k, v.toString()])) }, null, 2));
};

for (const s of plan.steps) {
  const account = accountFor(s.role, s.from);
  const wallet = createWalletClient({ account, chain: baseSepolia, transport: http(BASE_SEPOLIA_RPC) });
  let hash: Hex;
  if (s.fn === '(ETH transfer)') {
    hash = await wallet.sendTransaction({ to: s.to, value: BigInt(s.value ?? '0') });
  } else {
    // Steps after createJob use the id the contract really assigned to this job
    const args = s.args.map((a, i) => (i === 0 && s.fn !== 'createJob' && s.fn !== 'approve' && jobIds.has(s.job) ? jobIds.get(s.job)! : typeof a === 'string' && /^\d+$/.test(a) ? BigInt(a) : a));
    const abi = s.to.toLowerCase() === JOB_TOKEN.toLowerCase() ? ERC20_ABI : ERC8183_ABI;
    const { request } = await pub.simulateContract({ account, address: s.to, abi, functionName: s.fn, args } as any);
    hash = await wallet.writeContract(request as any);
  }
  const rc = await pub.waitForTransactionReceipt({ hash });
  const events = rc.logs.flatMap((l) => { try { const d = decodeEventLog({ abi: [...ERC8183_ABI, ...ERC20_ABI], data: l.data, topics: l.topics }); if (d.eventName === 'JobCreated') jobIds.set(s.job, (d.args as { jobId: bigint }).jobId); return [d.eventName]; } catch { return []; } });
  sent.push({ n: s.n, job: s.job, fn: s.fn, hash, url: `${EXPLORER}/tx/${hash}`, status: rc.status, events });
  out();
  console.error(`  sent #${s.n} ${s.fn}: ${rc.status} ${EXPLORER}/tx/${hash} ${events.join(', ')}`);
  if (rc.status !== 'success') throw new Error(`step ${s.n} reverted; stopped`);
}
for (const [job, id] of jobIds) {
  const j = await pub.readContract({ address: JOB_CONTRACT, abi: ERC8183_ABI, functionName: 'getJob', args: [id] });
  console.error(`  ${job}: job ${id} is ${STATUS[j.status] ?? j.status}`);
}
out();
