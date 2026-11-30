/**
 * Truvian's on-chain miner as a Telegraph provider (P2P.org use case #48):
 * what the node itself says about it, read from the node's free APIs and
 * written to rpc-assurance/provider-6194.json, signed like a memo.
 *
 *   npx tsx src/scripts/provider-profile.ts [--epochs 10]
 *
 * Reads (no payment, no transaction):
 *  - GET /api/miners/6194                      registration, intents, validation
 *  - GET /api/miners?intent=<INTENT>           catalog entry: node id, price, total_requests_served, latest scores
 *  - GET /leaderboard/miners[/epoch/<n>]       rank and score per intent, and the field it is ranked in
 *  - GET /v1/ledger/account/<miner wallet>     the wallet's ledger account on the node
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { signAnyMemo } from '../shield/memo.js';

const NODE = 'https://devnode.telegraphprotocol.com';
const REGISTRATION = 6194;
const SLUG = 'truvian-onchain-truth';
const args = process.argv.slice(2);
const epochsBack = Number(args[args.indexOf('--epochs') + 1] ?? 10) || 10;

async function get(path: string): Promise<{ status: number; body: any }> {
  const r = await fetch(`${NODE}${path}`, { signal: AbortSignal.timeout(20_000) });
  const text = await r.text();
  let body: any = text;
  try { body = JSON.parse(text); } catch { /* keep text */ }
  return { status: r.status, body };
}

const at = new Date().toISOString();
const registration = (await get(`/api/miners/${REGISTRATION}`)).body?.miner ?? null;
const intents: string[] = registration?.supported_intents ?? [];
const catalog = await get(`/api/miners?intent=${encodeURIComponent(intents[0] ?? 'ONCHAIN_TX_LOOKUP_GENERAL')}`);
const entry = Array.isArray(catalog.body) ? catalog.body.find((m: any) => m.slug === SLUG) ?? null : null;

const current = (await get('/leaderboard/miners')).body;
const epoch = Number(current?.epoch);
const boards: Array<{ epoch: number; intents: Record<string, any[]> }> = [{ epoch, intents: current?.intents ?? {} }];
for (let e = epoch - 1; e >= Math.max(1, epoch - epochsBack); e--) {
  const b = await get(`/leaderboard/miners/epoch/${e}`);
  if (b.status === 200 && b.body?.intents) boards.push({ epoch: e, intents: b.body.intents });
}

const standing = intents.map((intent) => {
  const history = boards.map((b) => {
    const rows = (b.intents[intent] ?? []) as Array<{ miner_slug: string; score: number; rank: number }>;
    const own = rows.find((r) => r.miner_slug === SLUG) ?? null;
    const best = rows.reduce((m, r) => Math.max(m, r.score), 0);
    return {
      epoch: b.epoch, ranked: rows.length, rank: own?.rank ?? null, score: own?.score ?? null, bestScore: rows.length ? best : null,
      /** Our score over the best miner's, as Season I's normalised performance */
      ofBest: own && best > 0 ? Math.round((own.score / best) * 1000) / 1000 : null,
      leader: rows.find((r) => r.rank === 1)?.miner_slug ?? null,
    };
  });
  return { intent, latest: history.find((h) => h.rank !== null) ?? null, history };
});

const ledger = (await get(`/v1/ledger/account/${registration?.miner_address ?? ''}`)).body;
const profile = {
  version: 'truvian-provider-profile/1', at, registration: REGISTRATION,
  nodeId: entry?.id ?? null, slug: SLUG, name: entry?.name ?? null, baseUrl: entry?.base_url ?? null,
  activation: registration?.activation_status ?? null, registeredAt: registration?.registered_at ?? null,
  yaml: { url: registration?.yaml_url ?? null, sha256: registration?.yaml_hash ?? null },
  intents, validation: registration?.validation ?? null,
  priceUsd: typeof entry?.min_price_usdc === 'number' ? entry.min_price_usdc / 1e6 : null,
  totalRequestsServed: entry?.total_requests_served ?? null,
  lastScoredEpoch: entry?.last_scored_epoch ?? null, lastScoredAt: entry?.last_scored_at ?? null,
  catalogScores: entry?.scores ?? null,
  standing,
  ledgerAccount: ledger,
  sources: [`${NODE}/api/miners/${REGISTRATION}`, `${NODE}/api/miners?intent=${intents[0]}`, `${NODE}/leaderboard/miners`, `${NODE}/leaderboard/miners/epoch/<n>`, `${NODE}/v1/ledger/account/${registration?.miner_address}`],
};
const dir = resolve(process.env.RPC_ASSURANCE_DIR ?? 'rpc-assurance');
mkdirSync(dir, { recursive: true });
const signed = await signAnyMemo(profile);
writeFileSync(join(dir, `provider-${REGISTRATION}.json`), JSON.stringify({ record: profile, ...signed }, null, 2));
console.log(`node id ${profile.nodeId}, ${profile.intents.length} intents, ${profile.totalRequestsServed} requests served, epoch ${epoch}`);
for (const s of standing) console.log(`  ${s.intent.padEnd(36)} ${s.latest ? `epoch ${s.latest.epoch}: rank ${s.latest.rank}/${s.latest.ranked}, score ${s.latest.score} (best ${s.latest.bestScore}, ${s.latest.ofBest} of best; leader ${s.latest.leader})` : 'not ranked in the epochs read'}`);
