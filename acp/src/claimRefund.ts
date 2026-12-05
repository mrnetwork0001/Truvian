/**
 * Get a client's escrow back from a funded job that expired without being
 * settled: calls the ACP contract's claimRefund(jobId), which the SDK does not
 * wrap. On 5 Dec 2026 job 83162 was delivered and accepted, but the demo
 * buyer had no ETH left to send its complete, and the job expired holding
 * $0.02. Prints the transaction.
 *
 *   npx tsx src/claimRefund.ts BUYER 83162
 */
import { ACP_ABI, ACP_CONTRACT_ADDRESSES } from '@virtuals-protocol/acp-node-v2';
import { encodeFunctionData } from 'viem';
import { createAgent, log } from './agent.js';
import { chain, type Role } from './config.js';
import { explorerTx } from './onchain.js';

const [roleArg, jobId] = process.argv.slice(2);
if (!roleArg || !jobId || !/^\d+$/.test(jobId)) throw new Error('usage: npx tsx src/claimRefund.ts <ROLE> <jobId>');
const agent = await createAgent(roleArg as Role);
const client = agent.getClient(chain().id) as unknown as { execute: (c: number, calls: Array<{ to: `0x${string}`; data: `0x${string}` }>) => Promise<string | string[]> };
const to = ACP_CONTRACT_ADDRESSES[chain().id] as `0x${string}`;
const data = encodeFunctionData({ abi: ACP_ABI, functionName: 'claimRefund', args: [BigInt(jobId)] });
const r = await client.execute(chain().id, [{ to, data }]);
for (const tx of Array.isArray(r) ? r : [r]) log(roleArg, `job ${jobId}: claimRefund ${explorerTx(tx)}`);
process.exit(0);
