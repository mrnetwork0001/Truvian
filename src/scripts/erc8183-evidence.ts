/**
 * The ERC-8183 job outcomes Truvian already has on chain (Ethereum use case
 * #53), read back from the receipts, not from our notes:
 *  - Acceptor's job contract on Base Sepolia, job 10: Truvian the seller,
 *    Acceptor's judge, completed and paid.
 *  - Virtuals ACP v2 on Base mainnet (0x238E…32E0, the SDK's
 *    ACP_CONTRACT_ADDRESSES[8453]). Its receipts carry the same ERC-8183 event
 *    topics as Acceptor's contract (JobFunded, JobSubmitted, JobCompleted,
 *    JobRejected, Refunded, PaymentReleased), so these are ERC-8183 jobs too.
 *    Truvian's agent 0x68c0…7e7e was the evaluator in 83057-83059 and the
 *    seller in 83055 and 83096. The buyer (Truvian Demo Buyer) and the
 *    provider in 83057-83059 (Truvian Demo Seller) are Truvian's own demo
 *    agents: these are our runs, not customers.
 *
 *   npx tsx src/scripts/erc8183-evidence.ts
 *
 * Output: agentic-commerce/erc8183-evidence.json (signed).
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPublicClient, decodeEventLog, http, parseAbi, type Hex } from 'viem';
import { base, baseSepolia } from 'viem/chains';
import { signAnyMemo } from '../shield/memo.js';
import { BASE_SEPOLIA_RPC, ERC8183_ABI, JOB_10, JOB_CONTRACT } from '../agentCommerce/erc8183.js';

const ACP_V2 = '0x238E541BfefD82238730D00a2208E5497F1832E0';
// ACP v2's JobCreated has a uint256 expiry (topic 0xb0f0239b…), Acceptor's a uint48 one.
const ACP_EXTRA = parseAbi([
  'event JobCreated(uint256 indexed jobId, address indexed client, address indexed provider, address evaluator, uint256 expiredAt, address hook)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);
const abi = [...ERC8183_ABI.filter((x) => !(x.type === 'event' && x.name === 'JobCreated')), ...ACP_EXTRA, ...ERC8183_ABI.filter((x) => x.type === 'event' && x.name === 'JobCreated')];

/** Transactions found by eth_getLogs on ACP v2 with topic1 = the job id (30 Nov 2026). */
const ACP_JOBS: Array<{ jobId: number; scenario: string; truvianRole: string; outcome: string; txs: Record<string, Hex>; memo: string | null; record: string }> = [
  { jobId: 83055, scenario: 'Truvian sells counterparty due diligence (Coinbase, Inc.)', truvianRole: 'provider (seller)', outcome: 'completed and paid', memo: 'yFfiYka5', record: 'acp/runs/2026-11-26T13-41-24-989Z.json',
    txs: { created: '0x48df00e896d6f44eff3eb19dfc1f9d0008577d85e107627a9ddc45c15bf93496', budget: '0x34ad1af8554cf4620db1f44a9890dd03df84fcde656693dfa8b18e08776b4682', funded: '0x72c14f5e9b79b8a8e7a1687f685dbaa3835488e1612bc65f8653465945fc3325', submitted: '0x98ad54c271f660a4516fcb59cd858ee5012b62744826c85e3971040692833286', settled: '0x22501be1de0f8acd844e4bd41d325301415d966a699a8d5535b13a9245234ce2' } },
  { jobId: 83057, scenario: 'correct delivery', truvianRole: 'evaluator', outcome: 'ACCEPTED: completed, provider paid', memo: 'Hehi_9kr', record: 'acp/runs/2026-11-26T15-47-40-998Z.json',
    txs: { created: '0x550be48f6850ac30790f3393b6fdc153e4094b8bd35b5f9fd7baea90e0c083e1', budget: '0x33a910eb67a5aac83c2f3a538d3b03fd1c764849f169e35ff3d390dcab839363', funded: '0x0973e09167e5128e29e9fb2c2d1b76dd2ec9068eeb08f3aed6d20c320a3318a1', submitted: '0xa40342324cc9a9384776f304e98a65287c55cd7f63ca4859df5bf605f331e724', settled: '0x24e351854814fc1d0b9c9a7d078b07e31af8d8d14874fa3bdab4660bc1e16d69' } },
  { jobId: 83058, scenario: 'incorrect delivery (sanctions claim flipped)', truvianRole: 'evaluator', outcome: 'REJECTED: rejected, buyer refunded', memo: 'pqnUapI_', record: 'acp/runs/2026-11-26T15-47-40-998Z.json',
    txs: { created: '0xc75edf9b6c8b0117ef2bd9fb14d121ce90ffa28aa49210719b5bb2d2ef37fd7d', budget: '0xa5cfa22e389fe9a7a42ae80c532410001b4bfac4b58ccb974490d1c7c241a749', funded: '0x07c6ac828e1f92084043449c24573a0d44ce680f9c04dc197eab06e8fedf0fe7', submitted: '0x40d29014872ad693a5b9c0e7f0f22040cd4f95d7477892464b0670dae3ef4e75', settled: '0x2d34a514f27055d7af18805d8f3d5f138929eb1c2f5553e84eb14272a7b45435' } },
  { jobId: 83059, scenario: 'incomplete delivery (registry claim left out)', truvianRole: 'evaluator', outcome: 'INCOMPLETE: rejected, buyer refunded', memo: 'DpzCNrrm', record: 'acp/runs/2026-11-26T15-47-40-998Z.json',
    txs: { created: '0x763fa9415b65cb8cebf4bfbdcaaf687f9b265f88fff2f000e7943cb9d14d359e', budget: '0xfa331c995d9175682f7f7968061eddeb47ea1c768c926a22d89f124037283ddb', funded: '0x068d08636308bdd64d9eff777790047cec06da1a8ae526614eb453e43661f010', submitted: '0xba2694d737992d69976b4da6338013345ca52f635e4de6f96b27d1d54d7515cc', settled: '0x9da99bf242ac5b0d4b3479569ab163f95bdeaf4e2c79d908c23ea887d4137773' } },
  { jobId: 83096, scenario: 'Truvian sells a Telegraph intelligence answer (ETH price)', truvianRole: 'provider (seller)', outcome: 'completed and paid', memo: null, record: 'acp/runs/2026-11-30T14-11-08-081Z.json',
    txs: { created: '0xb420d33722bb05a1e78d0cfa04b434740ba0592de7b419d6003e19ee51e176ef', budget: '0xe7fd6756ef54f0764a6e14c62619bdf88aa72bfbe9441f093a757e5a085662d6', funded: '0xc158d3727f006e6f1f3ae72c3fc8bebed1824c3a19127da9ec7c6af522c60272', submitted: '0xc969cae63534b95cffe5da337fc010072c4479ad7cd73b610fb4532e998b3c1d', settled: '0x804a910397acaab4d582504a4b7acf3425ac70c62e416c800d6abfb87663173d' } },
];

async function events(client: ReturnType<typeof createPublicClient>, hash: Hex, contract: string) {
  const rc = await client.getTransactionReceipt({ hash });
  return {
    status: rc.status, block: rc.blockNumber.toString(),
    events: rc.logs.filter((l) => l.address.toLowerCase() === contract.toLowerCase()).map((l) => {
      try {
        const d = decodeEventLog({ abi, data: l.data, topics: l.topics });
        return { event: d.eventName, args: Object.fromEntries(Object.entries(d.args as Record<string, unknown>).map(([k, v]) => [k, typeof v === 'bigint' ? v.toString() : v])) };
      } catch { return { event: `unknown ${l.topics[0]}`, args: { topics: l.topics.slice(1), data: l.data } }; }
    }),
  };
}

const mainnet = createPublicClient({ chain: base, transport: http('https://base-rpc.publicnode.com') });
const sepolia = createPublicClient({ chain: baseSepolia, transport: http(BASE_SEPOLIA_RPC) });
const acp = [];
for (const j of ACP_JOBS) {
  const steps: Record<string, unknown> = {};
  for (const [step, hash] of Object.entries(j.txs)) steps[step] = { hash, url: `https://basescan.org/tx/${hash}`, ...(await events(mainnet as any, hash, ACP_V2)) };
  acp.push({ ...j, network: 'Base mainnet (8453)', contract: ACP_V2, steps, memoUrl: j.memo ? `https://truvian.xyz/api/work/${j.memo}` : null });
  console.error(`  ACP ${j.jobId}: ${j.outcome}`);
}
const job10: Record<string, unknown> = {};
for (const [step, hash] of Object.entries(JOB_10.txs)) job10[step] = { hash, url: `https://sepolia.basescan.org/tx/${hash}`, ...(await events(sepolia as any, hash as Hex, JOB_CONTRACT)) };

const record = {
  version: 'truvian-erc8183-evidence/1', readAt: new Date().toISOString(),
  honesty: 'All transactions are read back from chain receipts on this run. In the ACP jobs the buyer (Truvian Demo Buyer) and, in 83057-83059, the provider (Truvian Demo Seller, delivering labelled fixtures) are Truvian\'s own demo agents: our runs, not customers. In Acceptor job 10 the buyer and the judge are Acceptor\'s, another Season II team.',
  acceptorJob10: { network: 'Base Sepolia (84532)', contract: JOB_CONTRACT, truvianRole: 'provider (seller)', outcome: 'completed and paid by Acceptor\'s judge', steps: job10 },
  acpV2: acp,
};
const signed = await signAnyMemo(record);
mkdirSync(resolve('agentic-commerce'), { recursive: true });
writeFileSync(resolve('agentic-commerce/erc8183-evidence.json'), JSON.stringify({ record, ...signed }, null, 2));
console.error('evidence -> agentic-commerce/erc8183-evidence.json');
