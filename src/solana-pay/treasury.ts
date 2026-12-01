/**
 * The gateway's devnet treasury: the address buyers pay (payTo).
 *
 * The gateway itself holds no Solana key: the facilitator pays the fees and
 * the buyer signs the transfer, so the server only needs an address to be
 * paid at (SOLANA_PAY_PAYTO). For devnet, Truvian derives that address from
 * its existing devnet wallet's key (SOLANA_DEVNET_KEY): sha256 of a fixed
 * label and the secret seeds a second keypair. Nothing new is stored; whoever
 * holds the devnet key can rebuild the treasury key to move its funds.
 *
 * A payment can only land in an existing associated token account (the
 * `exact` scheme's transaction holds the transfer and nothing that creates
 * one), so `ensureTreasuryAccounts` opens the treasury's account for each
 * accepted mint, paid by the existing devnet wallet. Devnet only.
 */
import { createHash } from 'node:crypto';
import { Connection, Keypair, PublicKey, sendAndConfirmTransaction, Transaction } from '@solana/web3.js';
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { devnetKeypair } from '../shield/solana.js';
import { programKey, RPC_URLS, SOLANA_DEVNET, type PayAsset } from './svm.js';

const LABEL = 'truvian/solana-pay/treasury/v1';

export function deriveTreasury(wallet: Keypair): Keypair {
  const seed = createHash('sha256').update(LABEL).update(wallet.secretKey).digest();
  return Keypair.fromSeed(seed);
}

/** The devnet treasury address (public), from SOLANA_DEVNET_KEY; null when no key is set. */
export function devnetTreasuryAddress(): string | null {
  const kp = devnetKeypair();
  return kp ? deriveTreasury(kp).publicKey.toBase58() : null;
}

export interface OpenedAccount {
  symbol: string;
  mint: string;
  ata: string;
  /** The transaction that opened it, or null when it was already open */
  signature: string | null;
}

/** Open the treasury's token account for each asset that lacks one, paid by the devnet wallet. */
export async function ensureTreasuryAccounts(assets: PayAsset[], owner: string): Promise<OpenedAccount[]> {
  const wallet = devnetKeypair();
  if (!wallet) throw new Error('SOLANA_DEVNET_KEY is not set');
  const conn = new Connection(RPC_URLS[SOLANA_DEVNET], 'confirmed');
  const out: OpenedAccount[] = [];
  for (const a of assets) {
    const programId = programKey(a.program);
    const mint = new PublicKey(a.mint);
    const ata = getAssociatedTokenAddressSync(mint, new PublicKey(owner), true, programId);
    if (await conn.getAccountInfo(ata, 'confirmed')) {
      out.push({ symbol: a.symbol, mint: a.mint, ata: ata.toBase58(), signature: null });
      continue;
    }
    const tx = new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(wallet.publicKey, ata, new PublicKey(owner), mint, programId));
    const signature = await sendAndConfirmTransaction(conn, tx, [wallet], { commitment: 'confirmed' });
    out.push({ symbol: a.symbol, mint: a.mint, ata: ata.toBase58(), signature });
  }
  return out;
}
