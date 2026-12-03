/**
 * Verify a Truvian memo in the visitor's browser, without trusting the server:
 * recompute the memo's sha256 from its canonical JSON (Web Crypto), rebuild the
 * signed message and recover the EIP-191 signer from the signature (viem).
 *
 * Built to src/shield/public/verify-memo.js by `npm run build:verify`; the desk
 * pages call window.TruvianVerify.verify(memo, signature).
 */
import { recoverMessageAddress, type Hex } from 'viem';
import { canonicalJson, MEMO_MESSAGE_PREFIX } from '../canonical.js';

/**
 * The memo key's public address, as published in the docs and README. Memos
 * signed by any other key are reported as not this Shield's. If SHIELD_MEMO_KEY
 * is ever replaced, this address must change with it.
 */
export const PUBLISHED_SIGNER = '0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245';

export interface BrowserVerification {
  sha256: string;
  message: string;
  recoveredSigner: string | null;
  signedByThisShield: boolean;
  error?: string;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verify(memo: unknown, signature: unknown): Promise<BrowserVerification> {
  const sha256 = await sha256Hex(canonicalJson(memo));
  const message = `${MEMO_MESSAGE_PREFIX}${sha256}`;
  if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(signature)) {
    return { sha256, message, recoveredSigner: null, signedByThisShield: false, error: 'the memo is unsigned or its signature is malformed' };
  }
  try {
    const recoveredSigner = await recoverMessageAddress({ message, signature: signature as Hex });
    return { sha256, message, recoveredSigner, signedByThisShield: recoveredSigner.toLowerCase() === PUBLISHED_SIGNER.toLowerCase() };
  } catch (err) {
    return { sha256, message, recoveredSigner: null, signedByThisShield: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * The line a desk page shows under "Verify signature": the browser's own check,
 * then whether the server's check (POST /api/memo/verify) agrees.
 */
export async function describe(memo: unknown, signature: unknown): Promise<string> {
  const local = await verify(memo, signature);
  let server: { signedByThisShield?: boolean } | null = null;
  try {
    const r = await fetch('/api/memo/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ memo, signature }) });
    server = (await r.json()) as { signedByThisShield?: boolean };
  } catch {
    server = null;
  }
  const head = local.signedByThisShield
    ? `valid, checked in your browser: sha256 ${local.sha256.slice(0, 16)}… recomputed, signed by ${local.recoveredSigner} (this Shield's memo key)`
    : `NOT this Shield's signature, checked in your browser${local.error ? `: ${local.error}` : local.recoveredSigner ? ` (recovered ${local.recoveredSigner})` : ''}`;
  if (!server || typeof server.signedByThisShield !== 'boolean') return `${head} · the server check did not answer`;
  return `${head} · the server check ${server.signedByThisShield === local.signedByThisShield ? 'agrees' : 'disagrees'}`;
}

(globalThis as unknown as { TruvianVerify: unknown }).TruvianVerify = { verify, describe, PUBLISHED_SIGNER };
