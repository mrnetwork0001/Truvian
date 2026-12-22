/**
 * ONCHAIN_METRIC_VERIFY_GENERAL: the native-coin balance (in gwei) and the
 * nonce (transactions sent) of an address at a block on Ethereum, Polygon PoS
 * or Arbitrum One.
 *
 * Read through Truvian's truth API code (src/truth/balance.ts): two archive
 * endpoints run by different providers are read at the stated block and must
 * return exactly the same balance and nonce; anything less is an error, never
 * a guess. The balance is exact (wei as a decimal string); balance_gwei is the
 * same value in gwei as a number for the scored field, with the exact decimal
 * string alongside.
 */
import { TruthError, balanceAt, parseBalanceQuery } from '../truth/balance.js';
import { LiveInputError, LiveUpstreamError } from './common.js';

const NATIVE: Record<string, string> = { ethereum: 'ETH', polygon: 'POL', arbitrum: 'ETH' };
const LABEL: Record<string, string> = { ethereum: 'Ethereum mainnet', polygon: 'Polygon PoS', arbitrum: 'Arbitrum One' };

export interface MetricAnswer {
  answer: string; brief: string; chain: string; address: string; block: string; metric: 'balance' | 'tx_count';
  balance_gwei: number; balance_gwei_exact: string; balance_wei: string; balance_native: string; tx_count: number;
  agreed_by: [string, string]; source: string; read_at: string;
}

export async function onchainMetric(raw: Record<string, unknown>): Promise<MetricAnswer> {
  const metricRaw = String(raw.metric ?? 'balance').trim().toLowerCase().replace(/[\s-]/g, '_');
  const metric: 'balance' | 'tx_count' = ['tx_count', 'nonce', 'txcount', 'transaction_count', 'transactions'].includes(metricRaw) ? 'tx_count' : 'balance';
  if (!['balance', 'tx_count', 'nonce', 'txcount', 'transaction_count', 'transactions', 'native_balance', ''].includes(metricRaw)) {
    throw new LiveInputError(`metric must be balance or tx_count; got ${String(raw.metric).slice(0, 30)}`);
  }
  let q;
  try {
    q = parseBalanceQuery(raw);
  } catch (err) {
    if (err instanceof TruthError) throw new LiveInputError(err.message);
    throw err;
  }
  let a;
  try {
    a = await balanceAt(q);
  } catch (err) {
    if (err instanceof TruthError) {
      if (err.status === 400 || err.status === 422) throw new LiveInputError(err.message);
      throw new LiveUpstreamError(err.message);
    }
    throw err;
  }
  const sym = NATIVE[a.chain] ?? 'native coin';
  const nativeStr = (() => {
    const wei = BigInt(a.balance_wei);
    const whole = wei / 10n ** 18n, frac = (wei % 10n ** 18n).toString().padStart(18, '0').replace(/0+$/, '');
    return frac ? `${whole}.${frac}` : `${whole}`;
  })();
  const lead = metric === 'tx_count'
    ? `Address ${a.address} had sent ${a.tx_count} transaction${a.tx_count === 1 ? '' : 's'} (nonce ${a.tx_count}) by the end of ${LABEL[a.chain]} block ${a.block}; its native balance there was ${a.balance_gwei} gwei (${nativeStr} ${sym}).`
    : `Address ${a.address} held ${a.balance_gwei} gwei (${nativeStr} ${sym}) at the end of ${LABEL[a.chain]} block ${a.block}; it had sent ${a.tx_count} transaction${a.tx_count === 1 ? '' : 's'} (nonce) by then.`;
  return {
    answer: `${lead} Two independent archive nodes agree exactly (${a.agreed_by.join(' and ')}).`,
    brief: metric === 'tx_count' ? `nonce ${a.tx_count} at ${a.chain} block ${a.block}` : `${a.balance_gwei} gwei at ${a.chain} block ${a.block}`,
    chain: a.chain,
    address: a.address,
    block: a.block,
    metric,
    balance_gwei: Number(a.balance_gwei),
    balance_gwei_exact: a.balance_gwei,
    balance_wei: a.balance_wei,
    balance_native: nativeStr,
    tx_count: a.tx_count,
    agreed_by: a.agreed_by,
    source: `${LABEL[a.chain]} archive nodes (${a.agreed_by.join(', ')}), read at the block`,
    read_at: new Date().toISOString(),
  };
}
