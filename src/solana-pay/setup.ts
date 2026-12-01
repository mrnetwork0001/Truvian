/**
 * One-time devnet setup for the Solana gateway:
 *
 *   DOTENV_CONFIG_PATH=.env npx tsx src/solana-pay/setup.ts
 *
 * Prints the treasury address to set as SOLANA_PAY_PAYTO and opens its token
 * accounts for the accepted dollar tokens (USDC devnet and tUSD), paid by the
 * existing devnet wallet. Prints public addresses and signatures only.
 */
import 'dotenv/config';
import { devnetKeypair } from '../shield/solana.js';
import { DEVNET_ASSETS, explorerTx, SOLANA_DEVNET } from './svm.js';
import { deriveTreasury, ensureTreasuryAccounts } from './treasury.js';

const wallet = devnetKeypair();
if (!wallet) throw new Error('SOLANA_DEVNET_KEY is not set');
const treasury = deriveTreasury(wallet).publicKey.toBase58();
console.log(`devnet wallet (buyer in the demo): ${wallet.publicKey.toBase58()}`);
console.log(`treasury (SOLANA_PAY_PAYTO):       ${treasury}`);
for (const a of await ensureTreasuryAccounts(Object.values(DEVNET_ASSETS), treasury)) {
  console.log(`${a.symbol.padEnd(5)} ${a.mint} -> ${a.ata} ${a.signature ? `opened ${explorerTx(SOLANA_DEVNET, a.signature)}` : 'already open'}`);
}
