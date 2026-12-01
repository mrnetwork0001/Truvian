/**
 * Was an agreed USDC payment delivered? (Ethereum use case #54.)
 *
 * An agreement names the chain, the transaction the payer gave as proof, the
 * payee and the minimum amount (and optionally a deadline). The evidence is
 * read from the chain: the receipt (from receipt archives only, so "not found"
 * means not found), the USDC Transfer logs in it, the block's time and whether
 * the block is final. For a CCTP transfer, the burn on the source chain, the
 * attestation Circle publishes, and whether the destination chain's
 * MessageTransmitter has used the message's nonce (the mint happened).
 *
 * `decide` and `decideCrossChain` are pure: delivered, not delivered, or needs
 * investigation, with every reason.
 */
export type Verdict = 'delivered' | 'not_delivered' | 'needs_investigation';

export interface SettlementAgreement {
  id: string;
  /** Always marks the agreement as an example: the transactions are real, the commercial terms are not */
  label: string;
  chain: 'ethereum' | 'base' | 'optimism' | 'arbitrum';
  txHash: `0x${string}`;
  payee: `0x${string}`;
  /** Minimum USDC, whole units as a decimal string */
  minUsdc: string;
  deadline?: string;
  crossChain?: { destChain: 'ethereum' | 'base' | 'optimism' | 'arbitrum'; destDomain: number };
  why: string;
}

export interface UsdcTransfer { from: string; to: string; raw: string }

export interface TxEvidence {
  chain: string;
  found: boolean;
  /** Receipt archives asked, when not found */
  asked: string[];
  status: 'success' | 'reverted' | null;
  blockNumber: string | null;
  blockTime: string | null;
  finalizedBlock: string | null;
  final: boolean | null;
  transfers: UsdcTransfer[];
  /** gasUsed x effectiveGasPrice + l1Fee (OP stack), in wei */
  feeWei: string | null;
  /** When not found on the agreed chain: the chains it was found on instead */
  foundOn: string[];
  source: string | null;
  error: string | null;
}

export interface CctpEvidence {
  burn: { amountRaw: string; mintRecipient: string; destinationDomain: number; maxFeeRaw: string; minFinalityThreshold: number } | null;
  attestation: { status: string | null; nonce: string | null; url: string; error: string | null };
  /** usedNonces(nonce) on the destination MessageTransmitterV2: 1 when the message was received (USDC minted) */
  destinationUsed: boolean | null;
  destinationSource: string | null;
  destinationError: string | null;
}

/** What a Telegraph miner said about the transaction, compared with the chain. */
export interface TxAnswerCheck { status: string | null; blockNumber: string | null; consistent: boolean | null; note: string }

export interface Decision { verdict: Verdict; reasons: string[]; paidRaw: string; telegraphConsistent: boolean | null }

/** Whole USDC (decimal string) to 6-decimal raw units. Pure. */
export function usdcRaw(whole: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(whole.trim());
  if (!m) throw new Error(`not a USDC amount: ${whole}`);
  return BigInt(m[1]!) * 1_000_000n + BigInt((m[2] ?? '').padEnd(6, '0') || '0');
}

export function fmtUsdc(raw: bigint): string {
  const neg = raw < 0n;
  const v = neg ? -raw : raw;
  const s = `${v / 1_000_000n}.${(v % 1_000_000n).toString().padStart(6, '0')}`.replace(/\.?0+$/, '');
  return `${neg ? '-' : ''}${s}`;
}

/** The miner's status in the intent's terms, for comparison with the chain. Pure. */
export function checkTxAnswer(ev: TxEvidence, fields: Record<string, unknown> | null): TxAnswerCheck {
  if (!fields) return { status: null, blockNumber: null, consistent: null, note: 'no usable Telegraph answer' };
  const status = typeof fields.status === 'string' ? fields.status.toLowerCase() : null;
  const block = fields.block_number === undefined || fields.block_number === null ? null : String(fields.block_number);
  const expected = !ev.found ? 'not_found' : ev.status === 'success' ? 'confirmed' : 'reverted';
  const problems: string[] = [];
  if (status !== expected) problems.push(`status "${status}" where the chain shows "${expected}"`);
  if (ev.found && block !== null && ev.blockNumber !== null && block !== ev.blockNumber) problems.push(`block ${block} where the chain shows ${ev.blockNumber}`);
  return { status, blockNumber: block, consistent: problems.length === 0, note: problems.length ? `miner answer inconsistent with the chain: ${problems.join('; ')}` : 'miner answer agrees with the chain' };
}

/** Delivered, not delivered, or needs investigation, for a same-chain USDC payment. Pure. */
export function decide(a: SettlementAgreement, ev: TxEvidence, tg: TxAnswerCheck | null): Decision {
  const reasons: string[] = [];
  const telegraphConsistent = tg?.consistent ?? null;
  if (tg && tg.consistent === false) reasons.push(tg.note);
  if (ev.error && !ev.found) return { verdict: 'needs_investigation', reasons: [`the ${a.chain} receipt could not be read: ${ev.error}`, ...reasons], paidRaw: '0', telegraphConsistent };
  if (!ev.found) {
    reasons.unshift(ev.foundOn.length
      ? `not found on ${a.chain} (asked ${ev.asked.length} receipt archives), but the same hash exists on ${ev.foundOn.join(', ')}: the payer settled on a chain other than the one agreed, so the payee must confirm it can receive there`
      : `not found on ${a.chain} by any of ${ev.asked.length} receipt archives: wrong hash or chain, not yet broadcast, or dropped`);
    return { verdict: 'needs_investigation', reasons, paidRaw: '0', telegraphConsistent };
  }
  if (ev.status === 'reverted') return { verdict: 'not_delivered', reasons: [`the transaction reverted in block ${ev.blockNumber}: no USDC moved`, ...reasons], paidRaw: '0', telegraphConsistent };
  const payee = a.payee.toLowerCase();
  const paid = ev.transfers.filter((t) => t.to.toLowerCase() === payee).reduce((s, t) => s + BigInt(t.raw), 0n);
  const want = usdcRaw(a.minUsdc);
  if (paid === 0n) {
    const went = ev.transfers.map((t) => `${fmtUsdc(BigInt(t.raw))} USDC to ${t.to}`).join(', ');
    return { verdict: 'not_delivered', reasons: [`no USDC reached the payee ${a.payee}${went ? `; the transaction moved ${went}` : '; the transaction moved no USDC'}`, ...reasons], paidRaw: '0', telegraphConsistent };
  }
  if (paid < want) return { verdict: 'not_delivered', reasons: [`the payee received ${fmtUsdc(paid)} USDC, ${fmtUsdc(want - paid)} short of the agreed ${a.minUsdc}`, ...reasons], paidRaw: paid.toString(), telegraphConsistent };
  if (a.deadline && ev.blockTime && Date.parse(ev.blockTime) > Date.parse(a.deadline)) return { verdict: 'not_delivered', reasons: [`paid at ${ev.blockTime}, after the agreed deadline ${a.deadline}`, ...reasons], paidRaw: paid.toString(), telegraphConsistent };
  reasons.unshift(`the payee received ${fmtUsdc(paid)} USDC (agreed at least ${a.minUsdc}) in block ${ev.blockNumber} at ${ev.blockTime}`);
  if (ev.final === false) {
    reasons.push(`block ${ev.blockNumber} is not yet final on ${a.chain} (finalized head ${ev.finalizedBlock}): a reorganisation could still undo it; check again once it is final`);
    return { verdict: 'needs_investigation', reasons, paidRaw: paid.toString(), telegraphConsistent };
  }
  if (ev.final === null) {
    reasons.push('finality could not be read');
    return { verdict: 'needs_investigation', reasons, paidRaw: paid.toString(), telegraphConsistent };
  }
  reasons.push(`block ${ev.blockNumber} is final (finalized head ${ev.finalizedBlock})`);
  return { verdict: 'delivered', reasons, paidRaw: paid.toString(), telegraphConsistent };
}

/** The same for a CCTP transfer: burned on the source chain, minted on the destination. Pure. */
export function decideCrossChain(a: SettlementAgreement, ev: TxEvidence, c: CctpEvidence, tg: { consistent: boolean | null; note: string } | null): Decision {
  const d = decideCctp(a, ev, c, tg?.consistent ?? null);
  // A miner that contradicts the chain is reported after the chain's evidence, never instead of it.
  if (tg && tg.consistent === false) d.reasons.push(`Telegraph disagrees: ${tg.note}`);
  return d;
}

function decideCctp(a: SettlementAgreement, ev: TxEvidence, c: CctpEvidence, telegraphConsistent: boolean | null): Decision {
  const reasons: string[] = [];
  if (!ev.found) return { verdict: 'needs_investigation', reasons: [`source transaction not found on ${a.chain}`, ...reasons], paidRaw: '0', telegraphConsistent };
  if (ev.status === 'reverted') return { verdict: 'not_delivered', reasons: ['the source transaction reverted: nothing was burned', ...reasons], paidRaw: '0', telegraphConsistent };
  if (!c.burn) return { verdict: 'not_delivered', reasons: ['the source transaction has no CCTP DepositForBurn: it is not a CCTP transfer', ...reasons], paidRaw: '0', telegraphConsistent };
  const dest = a.crossChain!;
  const recipient = `0x${c.burn.mintRecipient.slice(-40)}`.toLowerCase();
  if (c.burn.destinationDomain !== dest.destDomain) return { verdict: 'not_delivered', reasons: [`burned for CCTP domain ${c.burn.destinationDomain}, not ${dest.destChain} (domain ${dest.destDomain})`, ...reasons], paidRaw: '0', telegraphConsistent };
  if (recipient !== a.payee.toLowerCase()) return { verdict: 'not_delivered', reasons: [`the mint recipient is ${recipient}, not the payee ${a.payee}`, ...reasons], paidRaw: '0', telegraphConsistent };
  const atLeast = BigInt(c.burn.amountRaw) - BigInt(c.burn.maxFeeRaw);
  const want = usdcRaw(a.minUsdc);
  if (atLeast < want) return { verdict: 'not_delivered', reasons: [`burned ${fmtUsdc(BigInt(c.burn.amountRaw))} USDC with a fee of up to ${fmtUsdc(BigInt(c.burn.maxFeeRaw))}: the payee is guaranteed only ${fmtUsdc(atLeast)}, below the agreed ${a.minUsdc}`, ...reasons], paidRaw: '0', telegraphConsistent };
  reasons.unshift(`burned ${fmtUsdc(BigInt(c.burn.amountRaw))} USDC on ${a.chain} in block ${ev.blockNumber} for ${recipient} on ${dest.destChain} (fee at most ${fmtUsdc(BigInt(c.burn.maxFeeRaw))}, finality threshold ${c.burn.minFinalityThreshold})`);
  if (c.attestation.status !== 'complete') {
    reasons.push(`Circle's attestation is ${c.attestation.status ?? `unreadable (${c.attestation.error ?? 'no answer'})`}: the mint cannot have happened yet`);
    return { verdict: 'needs_investigation', reasons, paidRaw: '0', telegraphConsistent };
  }
  if (c.destinationUsed !== true) {
    reasons.push(c.destinationUsed === false
      ? `attested, but the message's nonce is unused on ${dest.destChain}: no one has submitted the mint yet, so the payee has not been paid`
      : `whether the mint happened on ${dest.destChain} could not be read (${c.destinationError ?? 'no answer'})`);
    return { verdict: 'needs_investigation', reasons, paidRaw: '0', telegraphConsistent };
  }
  reasons.push(`attested by Circle, and the nonce ${c.attestation.nonce} is used on ${dest.destChain}: the USDC was minted to the payee`);
  return { verdict: 'delivered', reasons, paidRaw: atLeast.toString(), telegraphConsistent };
}

/** Real transactions; the agreements around them are EXAMPLES that show each outcome. */
export const AGREEMENTS: SettlementAgreement[] = [
  { id: 'S-1', label: 'EXAMPLE agreement on a real Base transfer', chain: 'base', txHash: '0x654e020614784b8e6e0759157b7a08062adf6e7a373ad0f9816c7de24d2cc0b5', payee: '0x264bd8291fae1d75db2c5f573b07faa6715997b5', minUsdc: '3007.588864', deadline: '2026-12-01T00:00:00Z', why: 'payment as agreed, before the deadline' },
  { id: 'S-2', label: 'EXAMPLE agreement on a real Ethereum transfer', chain: 'ethereum', txHash: '0x02f1bfc6dfaf426a1dcf537f116bfbd33b6343ae962cb19b6c3cd9503c1b7c5b', payee: '0x09b92f2a8c01e8c41e47d0649ef9169c4530535c', minUsdc: '1000', why: 'an invoice of 1,000 USDC paid with a smaller transfer' },
  { id: 'S-3', label: 'EXAMPLE agreement on a real, reverted Ethereum transfer', chain: 'ethereum', txHash: '0x017adfdd4b00b044bcd0a75e773005f37d1c9d3155efad1d7c9b6eb24562d5de', payee: '0x3b7736cb95b1049d6a9f919cd0bce407841cd980', minUsdc: '5413.033344', why: 'the payer offers a transaction hash as proof, but the transaction failed' },
  { id: 'S-4', label: 'EXAMPLE agreement on a real Base transfer', chain: 'base', txHash: '0xf9bbcf6f0a20426cd426efc2f1f692628bbf08ae8beebfbe4ed4cf011d62f2b1', payee: '0x77b0d999195a301477494de535720b58fd085ab2', minUsdc: '15', why: 'the right amount sent to a different address than the agreed payee' },
  { id: 'S-5', label: 'EXAMPLE agreement on a real Base transfer, claimed on Arbitrum', chain: 'arbitrum', txHash: '0x0342f31eded92b404ab7cd2d6e5bd5de01e28b64b37ec911c695191aaec3285a', payee: '0x77b0d999195a301477494de535720b58fd085ab2', minUsdc: '10', why: 'settlement agreed on Arbitrum; the hash given is not on Arbitrum' },
  { id: 'S-7', label: 'EXAMPLE agreement on a real CCTP transfer, Base to Arbitrum', chain: 'base', txHash: '0x9576921e9b01a17d50cc4af9d21aee0be21f388d37e41f1015e20257266b1951', payee: '0x8694405ea183a604a9ed5eb94020614c40beb947', minUsdc: '1242.201229', crossChain: { destChain: 'arbitrum', destDomain: 3 }, why: 'cross-chain settlement: delivered only when minted on Arbitrum' },
];
