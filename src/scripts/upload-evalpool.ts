/**
 * Signs and uploads a JSONL file of evaluation-pool rows to the Telegraph node, credited to the
 * wallet in EVALPOOL_KEY_ENV (default REGISTRY_MINER_KEY, 0x5Eff…3a50). Free and off-chain.
 * Format and signing: https://anjoman.ai/docs/scoring/contribute-evaluation-data
 *
 *   npx tsx src/scripts/upload-evalpool.ts <INTENT> <rows.jsonl>          upload
 *   npx tsx src/scripts/upload-evalpool.ts <INTENT> --mine                our rows' states
 *
 * The file is sent byte for byte, so the signed body hash is the hash of what the node receives.
 * Never prints the key.
 */
import 'dotenv/config';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';

const NODE = process.env.TELEGRAPH_NODE_URL ?? 'https://devnode.telegraphprotocol.com';
const CHAIN_ID = 11155111; // the node's chain: Ethereum Sepolia
const [intent, file] = process.argv.slice(2);
if (!intent || !file) throw new Error('usage: upload-evalpool.ts <INTENT> <rows.jsonl | --mine>');

const keyEnv = process.env.EVALPOOL_KEY_ENV ?? 'REGISTRY_MINER_KEY';
const raw = process.env[keyEnv]?.trim();
if (!raw) throw new Error(`${keyEnv} is not set`);
const account = privateKeyToAccount((raw.startsWith('0x') ? raw : `0x${raw}`) as `0x${string}`);

if (file === '--mine') {
  const r = await (await fetch(`${NODE}/api/evalpool/submissions/mine?${new URLSearchParams({ submitter: account.address, intent_id: intent })}`)).json() as { count: number; rows: Array<{ status: string; reason_code?: string; provenance_class?: string }> };
  const tally: Record<string, number> = {};
  for (const row of r.rows ?? []) {
    const k = `${row.status}${row.reason_code ? `/${row.reason_code}` : ''} (${row.provenance_class ?? '?'})`;
    tally[k] = (tally[k] ?? 0) + 1;
  }
  console.log(JSON.stringify({ submitter: account.address, intent, count: r.count, tally }, null, 1));
  process.exit(0);
}

const body = readFileSync(file);
for (const [i, line] of body.toString('utf8').split('\n').entries()) {
  if (!line.trim()) continue;
  const o = JSON.parse(line) as Record<string, unknown>;
  if (o.intent_id && o.intent_id !== intent) throw new Error(`line ${i + 1} is for ${String(o.intent_id)}, not ${intent}`);
  if (o.label_kind === 'preference_pair' && !(o.truth && o.chosen && o.rejected)) throw new Error(`line ${i + 1} lacks truth/chosen/rejected`);
}
const bodySha = createHash('sha256').update(body).digest('hex');
const nonce = randomBytes(16).toString('hex');
const message = ['Telegraph eval-pool submission v1', `intent_id: ${intent}`, `body_sha256: ${bodySha}`, `nonce: ${nonce}`, `chain_id: ${CHAIN_ID}`].join('\n');
const signature = await account.signMessage({ message });

const status = async () => (await (await fetch(`${NODE}/api/evalpool/status?intent_id=${intent}`)).json()) as { by_state?: unknown; submitters?: number };
console.log(JSON.stringify({ intent, file, rows: body.toString('utf8').split('\n').filter((l) => l.trim()).length, contributor: account.address, bodySha, poolBefore: await status() }));
const res = await fetch(`${NODE}/api/evalpool/submissions?${new URLSearchParams({ intent_id: intent, submitter: account.address })}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-ndjson', 'X-Evalpool-Signature': signature, 'X-Evalpool-Nonce': nonce },
  body,
});
console.log(res.status, JSON.stringify(await res.json()));
