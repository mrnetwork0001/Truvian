/**
 * Settle a submitted job by hand, as its evaluator: for a job whose judgement
 * was made but whose complete/reject transaction failed (on 5 Dec 2026 the
 * demo buyer ran out of ETH for the bundler's prefund after accepting job
 * 83162). Prints the transaction.
 *
 *   npx tsx src/settleJob.ts BUYER 83162 accept "reason..."
 */
import { createAgent, log } from './agent.js';
import { chain, type Role } from './config.js';
import { explorerTx, instrument, type TxBook } from './onchain.js';

const [roleArg, jobId, action, ...why] = process.argv.slice(2);
if (!roleArg || !jobId || (action !== 'accept' && action !== 'reject') || !why.length) throw new Error('usage: npx tsx src/settleJob.ts <ROLE> <jobId> accept|reject <reason>');
const agent = await createAgent(roleArg as Role);
const txs: TxBook = new Map();
instrument(agent, txs);
await agent.start();
await new Promise((r) => setTimeout(r, 5000));
const s = agent.getSession(chain().id, jobId);
if (!s) throw new Error(`job ${jobId} is not among this agent's jobs`);
if (s.status !== 'submitted') throw new Error(`job ${jobId} is ${s.status}, not submitted`);
const reason = why.join(' ').slice(0, 900);
if (action === 'accept') await s.complete(reason);
else await s.reject(reason);
for (const t of txs.get(jobId) ?? []) log(roleArg, `job ${jobId}: ${t.step} ${explorerTx(t.tx)}`);
await agent.stop();
process.exit(0);
