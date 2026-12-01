/**
 * The ERC-8183 job contract on Base Sepolia that ran job 10 (Truvian seller,
 * Acceptor's judge): 0x9D4277CEB09DcFE557dDd1c06a593aA740D22b92.
 *
 * Its source is not verified on an explorer, so this ABI was derived from the
 * records, not guessed (30 Nov 2026):
 *  - every function selector below occurs in the contract's deployed bytecode
 *    (eth_getCode), and the five that job 10 called (createJob, setBudget,
 *    fund, submit, complete) are the selectors of its five transactions, whose
 *    calldata decodes with exactly these parameter types;
 *  - createJob's selector 0xbaf3ede2 is createJob(address,address,uint48,string,address,uint256);
 *    job 10 passed 0 as the last argument, whose name is not known;
 *  - event topics JobCreated, BudgetSet, JobFunded, JobSubmitted, JobCompleted,
 *    PaymentReleased and PlatformFeePaid are the topics in job 10's receipts;
 *    JobRejected and Refunded are assumed by analogy (no rejection has been
 *    seen on this contract), and the dry run reports which events reject emits;
 *  - getJob(10)'s return decodes as the tuple below (status 3 = Completed,
 *    budget 10 test USDC, Acceptor's hook, token 0xecc2…bdb3); fields 9, 11
 *    and 12 were zero and are not named.
 */
import { parseAbi } from 'viem';

export const JOB_CONTRACT = '0x9D4277CEB09DcFE557dDd1c06a593aA740D22b92' as const;
/** The token job 10 was priced and paid in: symbol "USDC", 6 decimals, a Base Sepolia test token. */
export const JOB_TOKEN = '0xecc22a8f6fd62388498fba19813e214605a2bdb3' as const;
export const BASE_SEPOLIA_RPC = 'https://sepolia.base.org';
export const EXPLORER = 'https://sepolia.basescan.org';

export const ERC8183_ABI = parseAbi([
  'function createJob(address provider, address evaluator, uint48 expiredAt, string description, address hook, uint256 arg5) returns (uint256)',
  'function setBudget(uint256 jobId, address token, uint256 amount, bytes optParams)',
  'function fund(uint256 jobId, address token, uint256 expectedBudget, bytes optParams)',
  'function submit(uint256 jobId, bytes32 deliverable, bytes optParams)',
  'function complete(uint256 jobId, bytes32 reason, bytes optParams)',
  'function reject(uint256 jobId, bytes32 reason, bytes optParams)',
  'function claimRefund(uint256 jobId)',
  'function jobCounter() view returns (uint256)',
  'function getJob(uint256 jobId) view returns ((address client, uint8 status, address provider, uint256 expiredAt, address evaluator, uint256 createdAt, uint256 budget, address hook, address token, uint256 field9, string description, uint256 field11, uint256 field12))',
  'function whitelistedHooks(address) view returns (bool)',
  'function treasury() view returns (address)',
  'event JobCreated(uint256 indexed jobId, address indexed client, address indexed provider, address evaluator, uint48 expiredAt, address hook)',
  'event BudgetSet(uint256 indexed jobId, address indexed token, uint256 amount)',
  'event JobFunded(uint256 indexed jobId, address indexed client, uint256 amount)',
  'event JobSubmitted(uint256 indexed jobId, address indexed provider, bytes32 deliverable)',
  'event JobCompleted(uint256 indexed jobId, address indexed evaluator, bytes32 reason)',
  'event JobRejected(uint256 indexed jobId, address indexed rejector, bytes32 reason)',
  'event PaymentReleased(uint256 indexed jobId, address indexed provider, uint256 amount)',
  'event PlatformFeePaid(uint256 indexed jobId, address indexed treasury, uint256 amount)',
  'event Refunded(uint256 indexed jobId, address indexed client, uint256 amount)',
]);

export const ERC20_ABI = parseAbi([
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
  'event Approval(address indexed owner, address indexed spender, uint256 value)',
]);

/** ERC-8183 job states, as getJob(10) reported Completed = 3. */
export const STATUS = ['Open', 'Funded', 'Submitted', 'Completed', 'Rejected', 'Expired'] as const;

/** Job 10's transactions, from acceptor-job/README.md (all read back on chain, 30 Nov 2026). */
export const JOB_10 = {
  id: 10,
  buyer: '0xF662dfB86ce0Ef24E7e3bc18D44a0ffcad496Bb4',
  seller: '0xD9b454154e13dD152C08d5ea7311f4d1a804e3A3',
  judge: '0x13DAdC0631DbFa7d96da672BC4d9d813dE97917A',
  hook: '0xb37c4439b1578aa034433f130ed3dfbff4944a46',
  txs: {
    createJob: '0x84874d19ba2b689d089b3c7319bb42f25c5ef2e729b2f3d5f73b1242fbc386a3',
    setBudget: '0x9034efd96717cfb5dd9842e9db9e02eef7abb140963cd8bb2ea87fd1130e7fb9',
    fund: '0xeff3dace8a9271805d4e226cec417a030297a43a964bea554d25946a93029ec5',
    submit: '0x4be7a1a4cecde33b118181ecd84353a5bf4fe504e183c1b9b4a0ecdf88cb7430',
    complete: '0x686539051f101d6b60b729a57a7561961df8324d2b453096c4a2063e57ba5455',
  },
} as const;

/** The same order as job 10, so the three deliverables can be compared with the one Acceptor accepted. */
export const ORDER = {
  entity: 'Circle Internet Group, Inc.',
  jurisdiction: 'US-DE',
  ask: 'Confirm where Circle Internet Group, Inc. is registered and whether it is active, and screen it against sanctions lists.',
};

export type Fixture = 'correct' | 'incorrect' | 'incomplete';

/**
 * Demo deliverables (test fixtures, labelled as such in the file itself):
 * correct = what job 10 delivered; incorrect = the sanctions finding flipped;
 * incomplete = the sanctions screen left out. Pure.
 */
export function deliverable(kind: Fixture): { demoFixture: Fixture; company: string; claims: Array<Record<string, unknown>> } {
  const registry = { kind: 'registry', entity: ORDER.entity, jurisdiction: ORDER.jurisdiction, active: true };
  const sanctions = { kind: 'sanctions', entity: ORDER.entity, listed: kind === 'incorrect' };
  return { demoFixture: kind, company: ORDER.entity, claims: kind === 'incomplete' ? [registry] : [registry, sanctions] };
}

/** What the evaluator does on chain for each verdict. Pure. */
export function settlementFor(verdict: string): 'complete' | 'reject' | 'hold' {
  if (verdict === 'ACCEPTED') return 'complete';
  if (verdict === 'REJECTED' || verdict === 'INCOMPLETE') return 'reject';
  return 'hold';
}
