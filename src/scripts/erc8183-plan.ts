/**
 * Prepare, and dry-run without sending anything, the ERC-8183 jobs that show
 * a REJECTED and an INCOMPLETE delivery being refused and refunded (Ethereum
 * use case #53), on the contract that ran job 10.
 *
 *   npx tsx src/scripts/erc8183-plan.ts [evaluations.json]
 *
 * 1. Read-only on Base Sepolia: job 10 (getJob), jobCounter, the wallets'
 *    ETH and test-USDC balances, and eth_call + eth_estimateGas of the steps
 *    whose preconditions hold today (approve, createJob).
 * 2. The whole sequence on a local anvil fork of Base Sepolia (no key is
 *    used: the fork impersonates the three addresses, and nothing leaves this
 *    machine): createJob, setBudget, approve, fund, submit, reject, for both
 *    jobs, with each step's gas, status and events, and the balances after.
 * 3. Writes agentic-commerce/plan/<time>.json (signed) with the exact
 *    transactions, their calldata and the wallet each needs.
 *
 * NOTHING IS SENT TO BASE SEPOLIA. Running the plan for real needs the user's approval.
 */
import 'dotenv/config';
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPublicClient, createWalletClient, decodeEventLog, encodeFunctionData, http, parseEther, type Address, type Hex } from 'viem';
import { baseSepolia } from 'viem/chains';
import { signAnyMemo } from '../shield/memo.js';
import { BASE_SEPOLIA_RPC, ERC20_ABI, ERC8183_ABI, EXPLORER, JOB_10, JOB_CONTRACT, JOB_TOKEN, ORDER, STATUS } from '../agentCommerce/erc8183.js';

const ROLES = {
  client: { address: '0xD9b454154e13dD152C08d5ea7311f4d1a804e3A3' as Address, env: 'ACCEPTOR_SELLER_KEY', note: 'Truvian wallet that was the seller in job 10; holds the 9.90 test USDC that job paid' },
  provider: { address: '0xCd0a2370F2dC12c1802707B7d9aB3fec891E3c02' as Address, env: 'TELEGRAPH_PAYER_KEY', note: 'Truvian test wallet with Base Sepolia ETH; acts as the DEMO provider that delivers the fixtures' },
  evaluator: { address: '0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245' as Address, env: 'SHIELD_MEMO_KEY', note: "Truvian's memo signer: the same key signs the evaluation memos, so the reject comes from the evaluator whose memo it cites" },
};
const BUDGET = 1_000_000n; // 1 test USDC per job
const EVALUATOR_GAS = parseEther('0.0005');

const evalFile = process.argv[2] ?? (() => {
  const d = resolve('agentic-commerce/evaluations');
  const f = readdirSync(d).filter((x) => x.endsWith('.json')).sort().pop();
  if (!f) throw new Error('run src/scripts/erc8183-evaluate.ts first');
  return join(d, f);
})();
const evals = JSON.parse(readFileSync(evalFile, 'utf8')).record.evaluations as Array<{ fixture: string; deliverableKeccak256: Hex; verdict: string; onChain: string; reasonBytes32: Hex }>;
const jobsToRun = evals.filter((e) => e.onChain === 'reject');
if (jobsToRun.length === 0) throw new Error(`no evaluation in ${evalFile} ended in reject`);

const startedAt = new Date().toISOString();
const real = createPublicClient({ chain: baseSepolia, transport: http(BASE_SEPOLIA_RPC) });
const log = (s: string) => console.error(s);

// 1. Read-only on the real network
const [jobCounter, job10, hookZeroAllowed, nowBlock] = await Promise.all([
  real.readContract({ address: JOB_CONTRACT, abi: ERC8183_ABI, functionName: 'jobCounter' }),
  real.readContract({ address: JOB_CONTRACT, abi: ERC8183_ABI, functionName: 'getJob', args: [10n] }),
  real.readContract({ address: JOB_CONTRACT, abi: ERC8183_ABI, functionName: 'whitelistedHooks', args: ['0x0000000000000000000000000000000000000000'] }),
  real.getBlock({ blockTag: 'latest' }),
]);
const balances = Object.fromEntries(await Promise.all(Object.entries(ROLES).map(async ([role, r]) => [role, {
  eth: (await real.getBalance({ address: r.address })).toString(),
  testUsdc: (await real.readContract({ address: JOB_TOKEN, abi: ERC20_ABI, functionName: 'balanceOf', args: [r.address] })).toString(),
}])));
const expiredAt = Number(nowBlock.timestamp) + 7 * 86_400;
const description = (fixture: string) => JSON.stringify({ type: 'due_diligence', company: ORDER.entity, requires: ['registration', 'sanctions'], ask: ORDER.ask, demo: `Truvian evaluator demonstration; the provider delivers a ${fixture} test fixture` });
const createArgs = (fixture: string) => [ROLES.provider.address, ROLES.evaluator.address, expiredAt, description(fixture), '0x0000000000000000000000000000000000000000' as Address, 0n] as const;

const realChecks: Record<string, unknown> = {};
for (const [name, call] of Object.entries({
  approve: { account: ROLES.client.address, address: JOB_TOKEN, abi: ERC20_ABI, functionName: 'approve', args: [JOB_CONTRACT, BUDGET * BigInt(jobsToRun.length)] },
  createJob: { account: ROLES.client.address, address: JOB_CONTRACT, abi: ERC8183_ABI, functionName: 'createJob', args: createArgs(jobsToRun[0]!.fixture) },
} as Record<string, any>)) {
  try {
    const sim = await real.simulateContract(call);
    const gas = await real.estimateContractGas(call);
    realChecks[name] = { ok: true, returns: String(sim.result), gas: gas.toString() };
  } catch (err) {
    realChecks[name] = { ok: false, error: (err instanceof Error ? err.message : String(err)).split('\n').slice(0, 3).join(' ') };
  }
  log(`  real eth_call ${name}: ${JSON.stringify(realChecks[name])}`);
}

// 2. Full dry run on a local fork
const port = 8600 + Math.floor(Math.random() * 300);
const anvil = spawn('anvil', ['--fork-url', BASE_SEPOLIA_RPC, '--port', String(port), '--silent'], { stdio: 'ignore' });
const forkUrl = `http://127.0.0.1:${port}`;
const fork = createPublicClient({ chain: baseSepolia, transport: http(forkUrl) });
const wallet = createWalletClient({ chain: baseSepolia, transport: http(forkUrl) });
const rpc = (method: string, params: unknown[]) => fetch(forkUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then((r) => r.json());
for (let i = 0; i < 60; i++) { try { await fork.getBlockNumber(); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }

interface Step { n: number; job: string; from: string; role: string; to: string; fn: string; args: unknown[]; calldata: Hex; value?: string; fork: { status: string; gasUsed: string; events: string[] } | null; error?: string }
const steps: Step[] = [];
const run = async (job: string, role: keyof typeof ROLES | 'provider-funds-evaluator', to: Address, abi: any, fn: string, args: readonly unknown[], value?: bigint): Promise<any> => {
  const from = role === 'provider-funds-evaluator' ? ROLES.provider.address : ROLES[role].address;
  const calldata = fn === '(ETH transfer)' ? '0x' : encodeFunctionData({ abi, functionName: fn, args } as any);
  const step: Step = { n: steps.length + 1, job, from, role, to, fn, args: args.map((a) => (typeof a === 'bigint' ? a.toString() : a)), calldata, fork: null, ...(value ? { value: value.toString() } : {}) };
  steps.push(step);
  try {
    const hash = await wallet.sendTransaction({ account: from, to, data: calldata, ...(value ? { value } : {}) } as any);
    const rc = await fork.waitForTransactionReceipt({ hash });
    const events = rc.logs.flatMap((l) => {
      try { const d = decodeEventLog({ abi: [...ERC8183_ABI, ...ERC20_ABI, ...(([{ type: 'event', name: 'Transfer', inputs: [{ name: 'from', type: 'address', indexed: true }, { name: 'to', type: 'address', indexed: true }, { name: 'value', type: 'uint256', indexed: false }] }]) as const)], data: l.data, topics: l.topics }); return [`${d.eventName}(${Object.values(d.args as Record<string, unknown>).map(String).join(', ')})`]; } catch { return [`unknown topic ${l.topics[0]} at ${l.address}`]; }
    });
    step.fork = { status: rc.status, gasUsed: rc.gasUsed.toString(), events };
    log(`  fork #${step.n} ${job} ${role} ${fn}: ${rc.status}, gas ${rc.gasUsed}; ${events.join('; ')}`);
    return rc;
  } catch (err) {
    step.error = (err instanceof Error ? err.message : String(err)).split('\n').slice(0, 4).join(' ');
    log(`  fork #${step.n} ${job} ${role} ${fn}: FAILED ${step.error}`);
    return null;
  }
};

let forkResult: Record<string, unknown> = {};
try {
  for (const r of Object.values(ROLES)) await rpc('anvil_impersonateAccount', [r.address]);
  const before = Object.fromEntries(await Promise.all(Object.entries(ROLES).map(async ([k, r]) => [k, (await fork.readContract({ address: JOB_TOKEN, abi: ERC20_ABI, functionName: 'balanceOf', args: [r.address] })).toString()])));
  await run('setup', 'provider-funds-evaluator', ROLES.evaluator.address, null, '(ETH transfer)', [], EVALUATOR_GAS);
  await run('setup', 'client', JOB_TOKEN, ERC20_ABI, 'approve', [JOB_CONTRACT, BUDGET * BigInt(jobsToRun.length)]);
  const jobs: Array<{ fixture: string; jobId: string | null; status: string | null }> = [];
  for (const e of jobsToRun) {
    const label = `job (${e.fixture})`;
    const rc = await run(label, 'client', JOB_CONTRACT, ERC8183_ABI, 'createJob', createArgs(e.fixture));
    const created = rc?.logs.map((l: any) => { try { return decodeEventLog({ abi: ERC8183_ABI, data: l.data, topics: l.topics }); } catch { return null; } }).find((d: any) => d?.eventName === 'JobCreated');
    const jobId = created ? BigInt((created.args as { jobId: bigint }).jobId) : null;
    if (jobId === null) { jobs.push({ fixture: e.fixture, jobId: null, status: null }); continue; }
    await run(label, 'provider', JOB_CONTRACT, ERC8183_ABI, 'setBudget', [jobId, JOB_TOKEN, BUDGET, '0x']);
    await run(label, 'client', JOB_CONTRACT, ERC8183_ABI, 'fund', [jobId, JOB_TOKEN, BUDGET, '0x']);
    await run(label, 'provider', JOB_CONTRACT, ERC8183_ABI, 'submit', [jobId, e.deliverableKeccak256, '0x']);
    await run(label, 'evaluator', JOB_CONTRACT, ERC8183_ABI, 'reject', [jobId, e.reasonBytes32, '0x']);
    const j = await fork.readContract({ address: JOB_CONTRACT, abi: ERC8183_ABI, functionName: 'getJob', args: [jobId] });
    jobs.push({ fixture: e.fixture, jobId: jobId.toString(), status: STATUS[j.status] ?? String(j.status) });
  }
  const after = Object.fromEntries(await Promise.all(Object.entries(ROLES).map(async ([k, r]) => [k, (await fork.readContract({ address: JOB_TOKEN, abi: ERC20_ABI, functionName: 'balanceOf', args: [r.address] })).toString()])));
  forkResult = { jobs, testUsdcBefore: before, testUsdcAfter: after };
} finally {
  anvil.kill();
}

const gasPrice = await real.getGasPrice();
const totalGas = steps.reduce((t, s) => t + BigInt(s.fork?.gasUsed ?? 0), 0n);
const byWallet = Object.fromEntries(Object.entries(ROLES).map(([k, r]) => [k, { address: r.address, keyInEnv: r.env, note: r.note, transactions: steps.filter((s) => s.from === r.address).length, gas: steps.filter((s) => s.from === r.address).reduce((t, s) => t + BigInt(s.fork?.gasUsed ?? 0), 0n).toString() }]));
const plan = {
  version: 'truvian-erc8183-plan/1', useCase: 'Ethereum #53 Independently Evaluated Agentic Commerce', startedAt, finishedAt: new Date().toISOString(),
  sentToNetwork: false,
  network: { name: 'Base Sepolia', chainId: 84532, rpc: BASE_SEPOLIA_RPC, contract: JOB_CONTRACT, token: JOB_TOKEN, explorer: `${EXPLORER}/address/${JOB_CONTRACT}` },
  evaluations: evalFile,
  read: { jobCounter: jobCounter.toString(), job10: { ...job10, status: STATUS[job10.status], expiredAt: job10.expiredAt.toString(), createdAt: job10.createdAt.toString(), budget: job10.budget.toString(), field9: job10.field9.toString(), field11: job10.field11.toString(), field12: job10.field12.toString() }, job10Txs: JOB_10.txs, zeroHookWhitelisted: hookZeroAllowed, balances, block: nowBlock.number.toString() },
  realNetworkChecks: realChecks,
  wallets: byWallet,
  steps,
  fork: forkResult,
  cost: { totalGas: totalGas.toString(), gasPriceWei: gasPrice.toString(), estimatedEth: Number(totalGas * gasPrice) / 1e18, note: 'Base Sepolia test ETH; L1 data fees on Base Sepolia add a few gwei-scale amounts per transaction (job 10 paid 0.0000007-0.0000025 ETH per transaction in total)', testUsdcLocked: (BUDGET * BigInt(jobsToRun.length)).toString(), testUsdcReturnedOnReject: 'see fork.testUsdcAfter' },
};
const signed = await signAnyMemo(plan);
const outDir = resolve('agentic-commerce/plan');
mkdirSync(outDir, { recursive: true });
const file = join(outDir, `${startedAt.replace(/[:.]/g, '-')}.json`);
writeFileSync(file, JSON.stringify({ plan, ...signed }, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
log(`plan: ${steps.length} transactions, ${steps.filter((s) => s.fork?.status === 'success').length} succeeded on the fork; ${JSON.stringify(forkResult.jobs ?? [])} -> ${file}`);
