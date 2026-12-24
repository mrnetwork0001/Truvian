/**
 * VALIDATOR_PERFORMANCE_VERIFY_GENERAL: an Ethereum beacon-chain validator's
 * effective balance, in gwei, with its status, actual balance and
 * withdrawal-credential type.
 *
 * Read from the standard beacon-node API (GET
 * /eth/v1/beacon/states/{state}/validators/{index}) on PublicNode's public
 * beacon endpoint, with ChainSafe's Lodestar endpoint as the fallback. The
 * head state is current; the finalized state is read alongside, and when the
 * two differ (an effective-balance update in the last two epochs) both are
 * reported and the head value is the answer.
 *
 * Effective balance is consensus state: every honest beacon node returns the
 * same number for the same state, so one answering node is enough.
 */
import { LiveInputError, LiveNotFoundError, LiveUpstreamError, TtlCache, getJson } from './common.js';
import { exactInteger } from '../config/intParam.js';

const NODES = ['https://ethereum-beacon-api.publicnode.com', 'https://lodestar-mainnet.chainsafe.io'];
const GWEI_PER_ETH = 1_000_000_000;

export function parseValidator(raw: unknown): string {
  const v = String(raw ?? '').trim();
  if (!v) throw new LiveInputError('validator_index is required, e.g. 1000');
  // The node sends large numbers as floats ("1.2e+06"); exactInteger takes them only when they are whole.
  const whole = exactInteger(v, 10);
  if (whole !== null) {
    const n = Number(whole);
    if (n > 1_000_000_000) throw new LiveInputError('validator_index is out of range');
    return String(n);
  }
  if (/^0x[0-9a-fA-F]{96}$/.test(v)) return v.toLowerCase();
  throw new LiveInputError(`"${v.slice(0, 40)}" is not a validator index (a whole number) or a 48-byte validator public key`);
}

async function readState(state: 'head' | 'finalized', id: string): Promise<{ node: string; data: any; finalized: boolean | null } | 'missing'> {
  let last: unknown;
  for (const node of NODES) {
    try {
      const d = await getJson(`${node}/eth/v1/beacon/states/${state}/validators/${id}`, { timeoutMs: 8_000 });
      if (!d?.data?.validator) throw new Error('reply has no validator record');
      return { node, data: d.data, finalized: typeof d.finalized === 'boolean' ? d.finalized : null };
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 404) return 'missing';
      last = err;
    }
  }
  throw new LiveUpstreamError(`no beacon node answered: ${last instanceof Error ? last.message : String(last)}`);
}

function credentialType(wc: string): string {
  const prefix = wc.slice(0, 4);
  if (prefix === '0x00') return '0x00 (BLS, no withdrawal address yet)';
  if (prefix === '0x01') return '0x01 (execution withdrawal address)';
  if (prefix === '0x02') return '0x02 (compounding, effective balance up to 2048 ETH)';
  return prefix;
}

export interface ValidatorAnswer {
  answer: string; brief: string; validator_index: number; pubkey: string; status: string;
  effective_balance: number; effective_balance_eth: number; balance_gwei: number; finalized_effective_balance: number | null;
  slashed: boolean; withdrawal_credentials_type: string; activation_epoch: string; exit_epoch: string;
  state: 'head'; source: string; source_url: string; read_at: string;
}

const cache = new TtlCache<ValidatorAnswer>(60_000, 5000);

export async function validator(raw: unknown): Promise<ValidatorAnswer> {
  const id = parseValidator(raw);
  const hit = cache.get(id);
  if (hit) return hit;
  const [head, fin] = await Promise.all([readState('head', id), readState('finalized', id).catch(() => null)]);
  if (head === 'missing') throw new LiveNotFoundError(`validator ${id} does not exist on the Ethereum beacon chain (the head state has no validator with that ${id.startsWith('0x') ? 'public key' : 'index'})`);
  const v = head.data.validator;
  const eb = Number(v.effective_balance);
  const bal = Number(head.data.balance);
  if (!Number.isFinite(eb) || !Number.isFinite(bal)) throw new LiveUpstreamError('the beacon node returned a validator record without numeric balances');
  const finEb = fin && fin !== 'missing' ? Number(fin.data.validator.effective_balance) : null;
  const index = Number(head.data.index);
  const ethEb = eb / GWEI_PER_ETH;
  const status = String(head.data.status);
  const differs = finEb != null && finEb !== eb;
  const out: ValidatorAnswer = {
    answer: `Ethereum validator ${index} has an effective balance of ${eb} gwei (${ethEb} ETH) at the current head state; its status is ${status}, its actual balance is ${bal} gwei (${bal / GWEI_PER_ETH} ETH)${v.slashed ? ', and it has been slashed' : ''}. Withdrawal credentials: ${credentialType(String(v.withdrawal_credentials))}.${differs ? ` The finalized state still shows ${finEb} gwei: the effective balance changed in the last two epochs.` : ''} Source: beacon-node API (${new URL(head.node).host}).`,
    brief: `validator ${index}: ${ethEb} ETH effective, ${status}`,
    validator_index: index,
    pubkey: String(v.pubkey),
    status,
    effective_balance: eb,
    effective_balance_eth: ethEb,
    balance_gwei: bal,
    finalized_effective_balance: finEb,
    slashed: Boolean(v.slashed),
    withdrawal_credentials_type: credentialType(String(v.withdrawal_credentials)),
    activation_epoch: String(v.activation_epoch),
    exit_epoch: String(v.exit_epoch),
    state: 'head',
    source: `Ethereum beacon-node API (${new URL(head.node).host})`,
    source_url: `${head.node}/eth/v1/beacon/states/head/validators/${id}`,
    read_at: new Date().toISOString(),
  };
  cache.set(id, out);
  return out;
}
