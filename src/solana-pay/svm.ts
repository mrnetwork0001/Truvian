/**
 * The x402 `exact` scheme on Solana (SVM), built on @solana/web3.js.
 *
 * Spec: coinbase/x402 specs/schemes/exact/scheme_exact_svm.md (read 2026-12-01).
 * The client signs a versioned transaction whose fee payer is the
 * facilitator's key (`extra.feePayer`) and leaves that signature empty:
 *
 *   1. ComputeBudget SetComputeUnitLimit
 *   2. ComputeBudget SetComputeUnitPrice   (<= 5 lamports per CU on the facilitator's fast path)
 *   3. spl-token / token-2022 TransferChecked  (payer's ATA -> payTo's ATA, exact amount)
 *   4. Memo                                   (extra.memo when given, else a random 16-byte hex nonce)
 *
 * The facilitator checks it (/verify), adds its fee-payer signature and sends
 * it (/settle). The buyer needs the token only, no SOL. The official
 * implementation is @x402/svm (on @solana/kit); this file is the same wire
 * format on the @solana/web3.js v1 that Truvian already ships, so no new
 * dependency is needed.
 *
 * This file also decodes such a transaction, so the gateway can see who pays,
 * how much, of which mint, to which account, before it asks a facilitator.
 */
import { createPublicKey, randomBytes, verify as nodeVerify } from 'node:crypto';
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import {
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token';

/** CAIP-2 ids x402 v2 uses for Solana (the genesis hash prefix). */
export const SOLANA_DEVNET = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1' as const;
export const SOLANA_MAINNET = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' as const;
export type SvmNetwork = typeof SOLANA_DEVNET | typeof SOLANA_MAINNET;

export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const COMPUTE_BUDGET_ID = ComputeBudgetProgram.programId;

export interface PayAsset {
  symbol: string;
  mint: string;
  decimals: number;
  program: 'spl-token' | 'spl-token-2022';
  /** What it is, said plainly to buyers */
  label: string;
}

/**
 * Dollar tokens the devnet gateway takes. Circle's devnet USDC is the real
 * one; tUSD is Truvian's own devnet test dollar (src/scripts/solana-devnet-fixtures.ts,
 * 25 Nov 2026), used while Circle's devnet faucet asks for a browser captcha.
 * Neither has any value.
 */
export const DEVNET_ASSETS: Record<string, PayAsset> = {
  USDC: { symbol: 'USDC', mint: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU', decimals: 6, program: 'spl-token', label: "USDC, Circle's devnet mint" },
  TUSD: { symbol: 'tUSD', mint: 'DThEeRe6uhj2eT8SLrjiLexUiuxrggysA4zCuHE2sUFb', decimals: 6, program: 'spl-token', label: "tUSD, Truvian's devnet test dollar (6 decimals, not USDC, no value)" },
};

export const RPC_URLS: Record<SvmNetwork, string> = {
  [SOLANA_DEVNET]: 'https://api.devnet.solana.com',
  [SOLANA_MAINNET]: 'https://api.mainnet-beta.solana.com',
};

export function explorerTx(network: string, signature: string | null): string | null {
  if (!signature) return null;
  return `https://explorer.solana.com/tx/${signature}${network === SOLANA_MAINNET ? '' : '?cluster=devnet'}`;
}

export function programKey(program: PayAsset['program']): PublicKey {
  return program === 'spl-token-2022' ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
}

/** The account a payment to `owner` must land in: its associated token account for the mint. */
export function destinationAta(owner: string, mint: string, program: PayAsset['program']): string {
  return getAssociatedTokenAddressSync(new PublicKey(mint), new PublicKey(owner), true, programKey(program)).toBase58();
}

/** Whole US dollars to the token's atomic units, without float drift. */
export function usdToAtomic(usd: number, decimals = 6): string {
  if (!Number.isFinite(usd) || usd <= 0) throw new Error('price must be a positive number of US dollars');
  const micros = BigInt(Math.round(usd * 1_000_000));
  return decimals >= 6 ? (micros * 10n ** BigInt(decimals - 6)).toString() : (micros / 10n ** BigInt(6 - decimals)).toString();
}

export interface BuildPaymentArgs {
  payer: Keypair;
  feePayer: string;
  payTo: string;
  mint: string;
  decimals: number;
  program: PayAsset['program'];
  amount: bigint;
  recentBlockhash: string;
  /** The seller's memo (extra.memo); a random nonce otherwise */
  memo?: string;
  computeUnitLimit?: number;
  /** Micro-lamports per CU; the facilitator's fast path takes at most 5 lamports (5,000,000) */
  computeUnitPriceMicroLamports?: number;
}

/** The partially signed payment transaction, base64 (the `payload.transaction` x402 sends). */
export function buildExactPayment(a: BuildPaymentArgs): string {
  const programId = programKey(a.program);
  const mint = new PublicKey(a.mint);
  const source = getAssociatedTokenAddressSync(mint, a.payer.publicKey, false, programId);
  const destination = getAssociatedTokenAddressSync(mint, new PublicKey(a.payTo), true, programId);
  const memoText = a.memo ?? randomBytes(16).toString('hex');
  const instructions: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: a.computeUnitLimit ?? 30_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: a.computeUnitPriceMicroLamports ?? 1 }),
    createTransferCheckedInstruction(source, mint, destination, a.payer.publicKey, a.amount, a.decimals, [], programId),
    // The memo names no signer: the fee payer must not appear in any instruction, and the payer need not.
    new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(memoText, 'utf8') }),
  ];
  const message = new TransactionMessage({ payerKey: new PublicKey(a.feePayer), recentBlockhash: a.recentBlockhash, instructions }).compileToV0Message();
  const tx = new VersionedTransaction(message);
  tx.sign([a.payer]);
  return Buffer.from(tx.serialize()).toString('base64');
}

export interface DecodedPayment {
  feePayer: string;
  /** The transfer's authority: who pays */
  payer: string;
  mint: string;
  source: string;
  destination: string;
  amount: bigint;
  decimals: number;
  program: PayAsset['program'];
  memo: string | null;
  recentBlockhash: string;
  /** The payer's signature is present and valid for the message */
  signedByPayer: boolean;
  instructionCount: number;
}

export class PaymentDecodeError extends Error {}

/**
 * Read a payment transaction without trusting it: exactly one TransferChecked
 * (spl-token or token-2022), compute-budget and memo instructions allowed
 * beside it, nothing else, no address lookup tables.
 */
export function decodeExactPayment(base64: string): DecodedPayment {
  let tx: VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(Buffer.from(base64, 'base64'));
  } catch (err) {
    throw new PaymentDecodeError(`not a serialized Solana transaction: ${err instanceof Error ? err.message : String(err)}`);
  }
  const msg = tx.message;
  if (msg.addressTableLookups.length > 0) throw new PaymentDecodeError('address lookup tables are not accepted');
  const keys = msg.staticAccountKeys;
  const feePayer = keys[0]!.toBase58();
  let transfer: { payer: string; mint: string; source: string; destination: string; amount: bigint; decimals: number; program: PayAsset['program'] } | null = null;
  let memo: string | null = null;
  for (const ix of msg.compiledInstructions) {
    const program = keys[ix.programIdIndex]!;
    const data = Buffer.from(ix.data);
    if (program.equals(COMPUTE_BUDGET_ID)) continue;
    if (program.equals(MEMO_PROGRAM_ID)) {
      if (memo !== null) throw new PaymentDecodeError('more than one memo instruction');
      memo = data.toString('utf8');
      continue;
    }
    if (program.equals(TOKEN_PROGRAM_ID) || program.equals(TOKEN_2022_PROGRAM_ID)) {
      // TransferChecked: tag 12, u64 amount (LE), u8 decimals; accounts source, mint, destination, authority
      if (data.length !== 10 || data[0] !== 12 || ix.accountKeyIndexes.length < 4) throw new PaymentDecodeError('the token instruction is not a TransferChecked');
      if (transfer) throw new PaymentDecodeError('more than one token transfer');
      const at = (i: number) => keys[ix.accountKeyIndexes[i]!]!.toBase58();
      transfer = {
        source: at(0), mint: at(1), destination: at(2), payer: at(3),
        amount: data.readBigUInt64LE(1), decimals: data[9]!,
        program: program.equals(TOKEN_2022_PROGRAM_ID) ? 'spl-token-2022' : 'spl-token',
      };
      continue;
    }
    throw new PaymentDecodeError(`unexpected program ${program.toBase58()} in the payment`);
  }
  if (!transfer) throw new PaymentDecodeError('no TransferChecked in the payment');
  if (transfer.payer === feePayer) throw new PaymentDecodeError('the fee payer cannot be the one paying');
  const signerIndex = keys.findIndex((k) => k.toBase58() === transfer!.payer);
  let signedByPayer = false;
  if (signerIndex >= 0 && signerIndex < msg.header.numRequiredSignatures) {
    const sig = tx.signatures[signerIndex];
    signedByPayer = !!sig && sig.some((b) => b !== 0) && verifyEd25519(msg.serialize(), sig, keys[signerIndex]!);
  }
  return { feePayer, ...transfer, memo, recentBlockhash: msg.recentBlockhash, signedByPayer, instructionCount: msg.compiledInstructions.length };
}

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
function verifyEd25519(message: Uint8Array, signature: Uint8Array, key: PublicKey): boolean {
  try {
    const pub = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, key.toBuffer()]), format: 'der', type: 'spki' });
    return nodeVerify(null, Buffer.from(message), pub, Buffer.from(signature));
  } catch {
    return false;
  }
}
