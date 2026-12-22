/**
 * Builds evaluation-pool rows for VALIDATOR_PERFORMANCE_VERIFY_GENERAL: the status, slashing history
 * and effective balance (in gwei) of an Ethereum beacon-chain validator at a stated, finalized slot.
 *
 * Every value is read at that slot from /eth/v1/beacon/states/{slot}/validators on two beacon nodes
 * that run different client software and are run by different organisations: ChainSafe's public
 * Lodestar node and Status's public Nimbus node. They must agree on every field of the validator's
 * record and on the state root, and the slot must be finalized on both. A finalized state never
 * changes, so a truth stays right for as long as the chain exists.
 *
 * The slot is the first slot of Lodestar's latest finalized epoch, the state its public node still holds
 * (it answers older states with "PoolExhausted"); SLOT names another. Validators are found by sampling
 * indices (salted hash, so a batch is reproducible) and reading them on Nimbus in batches; recently
 * slashed validators are found with the API's status filter. Each pick is then read on Lodestar in one
 * batched request and compared field by field (its public node rate-limits, so its reads are paced).
 * A row's source link is the validator's beaconcha.in page; the truth names the API path and both nodes.
 *
 * Cases, each with the mistake it invites as the worse answer:
 *   - compounding: a 0x02 (compounding) validator whose effective balance is above 32 ETH; worse
 *                  answer caps it at 32 ETH,
 *   - balance:     a 0x01 validator whose balance is above its effective balance; worse answer quotes
 *                  the balance as the effective balance,
 *   - below:       effective balance below 32 ETH; worse answer assumes 32 ETH,
 *   - unit:        the right amount in the wrong unit (the ETH figure, or the wei figure, labelled gwei),
 *   - withdrawn:   exited and fully withdrawn, effective balance 0; worse answer has it still staking,
 *   - exiting:     an exit is scheduled; worse answer has it active with no exit scheduled,
 *   - exited:      exited, balance not yet withdrawn; worse answer has it active and attesting,
 *   - slashed:     slashed; worse answer says it was never slashed.
 *
 *   EXCLUDE_FILE=<indices the node asked, one per line> BATCH=validator-batch1 npx tsx src/scripts/build-validator-pool.ts \
 *     > evaluator/pool-registry/validator-batch1.jsonl 2> evaluator/pool-registry/validator-batch1.manifest.local
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const SALT = process.env.BATCH ?? 'validator-batch1';
const SAMPLE = Number(process.env.SAMPLE ?? 3000);
const h = (s: string) => createHash('sha256').update(`${SALT}|${s}`).digest('hex');
const byHash = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => h(key(a)).localeCompare(h(key(b))));

const LODESTAR = 'https://lodestar-mainnet.chainsafe.io';
const NIMBUS = ['http://testing.mainnet.beacon-api.nimbus.team', 'http://unstable.mainnet.beacon-api.nimbus.team'];
const GENESIS_TIME = 1_606_824_023;
const FAR_FUTURE = '18446744073709551615';
const GWEI_32 = 32_000_000_000n;
const EXCLUDE = new Set(
  process.env.EXCLUDE_FILE ? readFileSync(process.env.EXCLUDE_FILE, 'utf8').split(/\s+/).filter(Boolean) : [],
);


// ------------------------------------------------------------------ reads

interface Rec {
  index: string; balance: string; status: string;
  validator: {
    pubkey: string; withdrawal_credentials: string; effective_balance: string; slashed: boolean;
    activation_eligibility_epoch: string; activation_epoch: string; exit_epoch: string; withdrawable_epoch: string;
  };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string, init?: RequestInit): Promise<{ status: number; body: any }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
  const text = await res.text();
  let body: any = null;
  try { body = JSON.parse(text); } catch { /* not JSON: an HTML error page */ }
  return { status: res.status, body };
}

async function nimbus(path: string, init?: RequestInit): Promise<any> {
  for (const base of NIMBUS) {
    try {
      const r = await getJson(`${base}${path}`, init);
      if (r.status === 200 && r.body) return { ...r.body, by: new URL(base).host };
    } catch { /* the next Nimbus endpoint */ }
  }
  throw new Error(`no Nimbus endpoint answered ${path}`);
}

/**
 * Lodestar, paced (its public node rate-limits hard), retried on 429. It answers a state only while
 * that state is cached, so a slot that has dropped out ("PoolExhausted") stops the build: rerun it.
 */
let lastLodestar = 0;
async function lodestar(path: string, init?: RequestInit): Promise<any> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const wait = lastLodestar + 6_000 - Date.now();
    if (wait > 0) await sleep(wait);
    lastLodestar = Date.now();
    const r = await getJson(`${LODESTAR}${path}`, init).catch(() => ({ status: 0, body: null }));
    if (r.status === 200 && r.body) return r.body;
    if (r.status === 404) return null;
    if (r.body?.message === 'PoolExhausted') throw new Error(`Lodestar no longer holds the state for ${path}; rerun`);
    await sleep(r.status === 429 ? 30_000 : 5_000);
  }
  throw new Error(`Lodestar did not answer ${path}`);
}

const canon = (r: Rec) => JSON.stringify({
  index: r.index, balance: r.balance, status: r.status,
  validator: {
    pubkey: r.validator.pubkey, withdrawal_credentials: r.validator.withdrawal_credentials,
    effective_balance: r.validator.effective_balance, slashed: r.validator.slashed,
    activation_eligibility_epoch: r.validator.activation_eligibility_epoch, activation_epoch: r.validator.activation_epoch,
    exit_epoch: r.validator.exit_epoch, withdrawable_epoch: r.validator.withdrawable_epoch,
  },
});

// The slot: the first slot of Lodestar's latest finalized epoch (the state it still holds), unless SLOT
// names one. It must be finalized on both nodes, and both must hold the same state there.
const finL = (await lodestar('/eth/v1/beacon/states/head/finality_checkpoints')).data.finalized.epoch as string;
const SLOT = Number(process.env.SLOT ?? Number(finL) * 32);
if (SLOT % 32 !== 0) throw new Error('SLOT must be the first slot of an epoch');
const EPOCH = SLOT / 32;
const finN = (await nimbus('/eth/v1/beacon/states/head/finality_checkpoints')).data.finalized.epoch as string;
if (Number(finL) < EPOCH || Number(finN) < EPOCH) throw new Error(`epoch ${EPOCH} not finalized (Lodestar ${finL}, Nimbus ${finN})`);
const rootRead = await nimbus(`/eth/v1/beacon/states/${SLOT}/root`);
const rootN = rootRead.data.root as string, nimbusHost = rootRead.by as string;

// How many validators the state holds: the highest index that answers.
let lo = 0, hi = 4_000_000;
while (hi - lo > 1) {
  const mid = Math.floor((lo + hi) / 2);
  const r = await getJson(`${NIMBUS[0]}/eth/v1/beacon/states/${SLOT}/validators/${mid}`).catch(() => ({ status: 0, body: null }));
  if (r.status === 200) lo = mid; else if (r.status === 404 || r.status === 400) hi = mid; else throw new Error(`Nimbus answered ${r.status} for ${mid}`);
}
const COUNT = lo + 1;

// Sample on Nimbus.
const ids = new Set<string>();
for (let k = 0; ids.size < SAMPLE && k < SAMPLE * 2; k++) {
  const i = String(parseInt(h(`index|${k}`).slice(0, 12), 16) % COUNT);
  if (!EXCLUDE.has(i)) ids.add(i);
}
const sampled = new Map<string, Rec>();
const idList = [...ids];
for (let i = 0; i < idList.length; i += 500) {
  const r = await nimbus(`/eth/v1/beacon/states/${SLOT}/validators`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: idList.slice(i, i + 500) }),
  });
  for (const v of r.data as Rec[]) sampled.set(v.index, v);
}
for (const status of ['active_slashed', 'exited_slashed']) {
  const r = await nimbus(`/eth/v1/beacon/states/${SLOT}/validators?status=${status}`);
  for (const v of r.data as Rec[]) if (!EXCLUDE.has(v.index)) sampled.set(v.index, v);
}

// ------------------------------------------------------------------ cases

type Kind = 'compounding' | 'balance' | 'below' | 'unit' | 'withdrawn' | 'exiting' | 'exited' | 'slashed';
const CAP: Record<Kind, number> = { compounding: 9, balance: 8, below: 6, unit: 7, withdrawn: 8, exiting: 8, exited: 5, slashed: 4 };
const cred = (v: Rec) => v.validator.withdrawal_credentials.slice(0, 4);
const eb = (v: Rec) => BigInt(v.validator.effective_balance);
const bal = (v: Rec) => BigInt(v.balance);

function kindsOf(v: Rec): Kind[] {
  const s = v.status, x = v.validator;
  if (x.slashed) return ['slashed'];
  const out: Kind[] = [];
  if (s === 'active_ongoing' && cred(v) === '0x02' && eb(v) > GWEI_32) out.push('compounding');
  if (s === 'active_ongoing' && cred(v) === '0x01' && eb(v) < GWEI_32) out.push('below');
  if (s === 'active_ongoing' && cred(v) === '0x01' && eb(v) === GWEI_32 && bal(v) - eb(v) >= 5_000_000n) out.push('balance');
  if (s === 'active_ongoing' && cred(v) === '0x01' && eb(v) === GWEI_32) out.push('unit');
  if (s === 'active_exiting') out.push('exiting');
  if (s === 'exited_unslashed' || s === 'withdrawal_possible') out.push('exited');
  if (s === 'withdrawal_done' && eb(v) === 0n && bal(v) === 0n) out.push('withdrawn');
  return out;
}

const picks: Array<{ kind: Kind; v: Rec }> = [];
const used = new Set<string>();
const order: Kind[] = ['slashed', 'below', 'exited', 'compounding', 'exiting', 'withdrawn', 'balance', 'unit'];
const pool = byHash([...sampled.values()], (v) => v.index);
for (const kind of order) {
  let n = 0;
  for (const v of pool) {
    if (n >= CAP[kind]) break;
    if (used.has(v.index) || !kindsOf(v).includes(kind)) continue;
    picks.push({ kind, v }); used.add(v.index); n++;
  }
}

// Confirm every pick on Lodestar, field by field.
interface Case { kind: Kind; v: Rec }
const cases: Case[] = [];
const dropped: unknown[] = [];
let lodestarFlags: unknown = null;
const confirmed = new Map<string, Rec>();
const batch = await lodestar(`/eth/v1/beacon/states/${SLOT}/validators`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: picks.map((p) => p.v.index) }),
});
for (const v of (batch?.data ?? []) as Rec[]) confirmed.set(v.index, v);
lodestarFlags = { finalized: batch?.finalized, execution_optimistic: batch?.execution_optimistic, read: 'one batched POST' };
const rootL = (await lodestar(`/eth/v1/beacon/states/${SLOT}/root`)).data.root as string;
if (rootL !== rootN) throw new Error(`state roots differ at slot ${SLOT}: Lodestar ${rootL}, Nimbus ${rootN}`);
for (const p of picks) {
  try {
    let l = confirmed.get(p.v.index);
    if (!l) {
      const r = await lodestar(`/eth/v1/beacon/states/${SLOT}/validators/${p.v.index}`);
      if (!r) { dropped.push({ index: p.v.index, kind: p.kind, why: 'Lodestar: no such validator' }); continue; }
      l = r.data as Rec;
      lodestarFlags ??= { finalized: r.finalized, execution_optimistic: r.execution_optimistic, read: 'paced GETs' };
    }
    if (canon(l) !== canon(p.v)) { dropped.push({ index: p.v.index, kind: p.kind, why: 'Lodestar and Nimbus disagree' }); continue; }
    cases.push(p);
  } catch (err) {
    dropped.push({ index: p.v.index, kind: p.kind, why: (err as Error).message.slice(0, 200) });
  }
}

// ------------------------------------------------------------------ text

const eth = (g: bigint) => {
  const whole = g / 1_000_000_000n, frac = (g % 1_000_000_000n).toString().padStart(9, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
};
const num = (n: number | string) => Number(n).toLocaleString('en-US');
const day = (epoch: string | number) => new Date((GENESIS_TIME + Number(epoch) * 384) * 1000).toISOString().slice(0, 10);
const slotTime = new Date((GENESIS_TIME + SLOT * 12) * 1000).toISOString().slice(0, 16).replace('T', ' ');
const CRED: Record<string, string> = {
  '0x00': 'type 0x00 (BLS withdrawal credentials, never set to an execution address)',
  '0x01': 'type 0x01 (an execution-layer withdrawal address; effective balance capped at 32 ETH)',
  '0x02': 'type 0x02 (compounding, EIP-7251; effective balance can rise above 32 ETH, up to 2,048 ETH)',
};

function statusText(v: Rec): string {
  const x = v.validator;
  switch (v.status) {
    case 'active_ongoing': return 'active, with no exit scheduled';
    case 'active_exiting': return `active but exiting, with its exit scheduled for epoch ${num(x.exit_epoch)} (${day(x.exit_epoch)}), withdrawable from epoch ${num(x.withdrawable_epoch)}`;
    case 'active_slashed': return `slashed and being forced out, still in the active set until its exit epoch ${num(x.exit_epoch)} (${day(x.exit_epoch)}), withdrawable from epoch ${num(x.withdrawable_epoch)}`;
    case 'exited_slashed': return `slashed and exited at epoch ${num(x.exit_epoch)}, withdrawable from epoch ${num(x.withdrawable_epoch)}`;
    case 'exited_unslashed': return `exited at epoch ${num(x.exit_epoch)} (${day(x.exit_epoch)}) without being slashed, withdrawable from epoch ${num(x.withdrawable_epoch)}`;
    case 'withdrawal_possible': return `exited at epoch ${num(x.exit_epoch)} (${day(x.exit_epoch)}) and withdrawable since epoch ${num(x.withdrawable_epoch)}, its balance not yet swept`;
    case 'withdrawal_done': return `exited at epoch ${num(x.exit_epoch)} (${day(x.exit_epoch)}) and fully withdrawn`;
    default: return v.status;
  }
}

const NOTE: Record<Kind, (v: Rec) => string> = {
  compounding: () => 'Its credentials are compounding (0x02), so its effective balance is not capped at 32 ETH.',
  balance: () => 'The effective balance is not the balance: it moves in whole-ETH steps with hysteresis, and a 0x01 validator\'s is capped at 32 ETH.',
  below: () => 'Its effective balance is below 32 ETH because its balance dropped; the effective balance moves in whole-ETH steps with hysteresis.',
  unit: () => '32 ETH is 32,000,000,000 gwei.',
  withdrawn: () => 'Its stake has been withdrawn, so its effective balance is 0 and it no longer attests or proposes.',
  exiting: () => 'An exiting validator keeps its duties and effective balance until its exit epoch.',
  exited: () => 'An exited validator no longer attests or proposes; its effective balance stays until the balance is withdrawn.',
  slashed: (v) => {
    // A slashed validator becomes withdrawable 8,192 epochs after the slashing, unless its exit is later.
    const x = v.validator, at = Number(x.withdrawable_epoch) - 8_192;
    const when = x.exit_epoch !== FAR_FUTURE && Number(x.withdrawable_epoch) > Number(x.exit_epoch) + 256
      ? ` It was slashed in epoch ${num(at)} (${day(at)}): a slashed validator becomes withdrawable 8,192 epochs after the slashing.` : '';
    return `The slashed flag is permanent: the validator is forced to exit and cannot withdraw before epoch ${num(x.withdrawable_epoch)}.${when}`;
  },
};

const SCEN = [
  'A staking-pool operator reconciling its node registry needs the beacon-chain record of validator {v} as of epoch {epoch} (slot {slot}).',
  'An auditor checking a custodian\'s staking report samples validator {v} at slot {slot}, the first slot of epoch {epoch}.',
  'A restaking protocol\'s risk desk screens validator {v} before accepting it as collateral, using the epoch {epoch} snapshot.',
  'A tax accountant valuing a client\'s staked ETH looks at validator {v} at the start of epoch {epoch}.',
  'A slashing-insurance underwriter quoting cover for validator {v} wants its record at slot {slot}.',
  'A delegator comparing node operators pulls up validator {v} at epoch {epoch}.',
  'An exchange\'s proof-of-reserves sample includes validator {v}, with the cut-off at slot {slot}.',
  'Our validator dashboard is missing its epoch {epoch} data point for index {v}.',
  'A research note on exits and consolidations uses validator {v} at epoch {epoch} as an example.',
  'A due-diligence questionnaire for a staking-as-a-service provider lists validator {v}, to be answered as of slot {slot}.',
  'An incident review after a client bug looks at what happened to validator {v} by epoch {epoch}.',
  'A liquid-staking oracle report for epoch {epoch} includes validator {v}.',
  'Before buying a validator position, a compliance officer checks index {v} as of slot {slot}.',
  'A blockchain course assignment asks students to look up validator {v} at epoch {epoch}.',
  'A home staker who inherited the keys to validator {v} wants to know where it stood at slot {slot}.',
  'An alert fired for validator {v}, and the on-call engineer needs the facts at epoch {epoch}.',
  'A DVT cluster migration plan covers validator {v}; the planning snapshot is slot {slot}.',
  'A journalist checking a social-media claim about validator {v} wants the record at epoch {epoch}.',
  'A lender appraising staked ETH offered as collateral looks at validator {v} at slot {slot}.',
  'Quarter-end accounts that closed at epoch {epoch} include validator {v}.',
  'A decentralisation study draws validator {v} in its sample, taken at slot {slot}.',
  'A marketplace listing that sells validator {v} must state its on-chain record as of epoch {epoch}.',
  'A DAO treasury committee reviewing its staking keys asks about validator {v} at slot {slot}.',
  'An investigator following up a tip about validator {v} checks the chain at epoch {epoch}.',
  'A regression test for our beacon indexer replays epoch {epoch} and compares validator {v}.',
  'A consolidation planner deciding which validators to merge reviews index {v} at slot {slot}.',
  'A reward-sharing contract settles with the operator of validator {v} using the state at epoch {epoch}.',
  'An estate executor listing digital assets needs validator {v}\'s record at slot {slot}.',
  'A staking-yield study that leaves out slashed and exited validators screens index {v} at epoch {epoch}.',
  'A support ticket from the owner of validator {v} asks what the chain showed at slot {slot}.',
  'A risk model for an ETF\'s staking sleeve flags validator {v} for review at epoch {epoch}.',
  'Reconciling node-operator invoices requires the state of validator {v} at slot {slot}.',
  'A custody provider\'s monthly attestation letter covers validator {v} as of epoch {epoch}.',
  'A pension fund\'s staking pilot reports on validator {v} at slot {slot}.',
  'A seller offering validator {v} over the counter says it is in good standing; the buyer checks epoch {epoch}.',
  'An operator\'s quarterly service-level review pulls validator {v} from the chain at slot {slot}.',
  'A forensic accountant tracing staking income needs validator {v}\'s record at epoch {epoch}.',
  'The QA team of a beacon-chain explorer spot-checks validator {v} against slot {slot}.',
  'Our risk engine refuses validators it cannot place, so index {v} is looked up at epoch {epoch}.',
  'A bridge that accepts staked-ETH proofs verifies validator {v} at slot {slot}.',
  'A family office reviewing its solo-staking setup asks about validator {v} at epoch {epoch}.',
  'Before renewing a hosting contract, a staker reviews validator {v} as of slot {slot}.',
  'A podcast on validator economics mentions index {v}; the producer fact-checks it at epoch {epoch}.',
  'A smart-contract wallet that manages validator {v} needs its consensus record at slot {slot}.',
  'A regulator\'s information request asks a staking firm about validator {v} at epoch {epoch}.',
  'Our data pipeline flagged validator {v} as an outlier at slot {slot}, and an analyst is checking it.',
  'An airdrop rule leaves out slashed validators, so index {v} is checked at epoch {epoch}.',
  'A hackathon team testing a validator monitor picks validator {v} at slot {slot}.',
  'A merger of two staking businesses lists validator {v} among the assets, with the record date at epoch {epoch}.',
  'A client asks why validator {v} looks different on two explorers; settle it at slot {slot}.',
] as const;
const ASK_BAL = [
  'What was its effective balance in gwei, and had it ever been slashed?',
  'Give its effective balance at that point, in gwei, and say whether it had been slashed.',
  'Report the effective balance (gwei) and its slashing history.',
  'What effective balance did the beacon state record for it, in gwei? Has it been slashed?',
  'State its effective balance in gwei and whether it was still in good standing, never slashed.',
  'How much of its stake counted for rewards (its effective balance, in gwei), and was it ever slashed?',
] as const;
const ASK_STATUS = [
  'Was it still active, had it been slashed, and what was its effective balance in gwei?',
  'What was its status, its slashing history and its effective balance in gwei?',
  'Is it still validating? Give its status, whether it was slashed, and its effective balance in gwei.',
  'Had it exited or been slashed, and what effective balance in gwei did it carry?',
  'Was it attesting at that point, and what were its slashing record and effective balance (gwei)?',
] as const;
const STATUS_KINDS = new Set<Kind>(['withdrawn', 'exiting', 'exited', 'slashed']);

// Each scenario is used at most twice, each time with a different ask.
const scenOrder = byHash(SCEN.map((_, i) => i), (i) => `scen|${i}`);
let si = 0;
const askUse = new Map<number, Set<string>>();

const counts: Record<string, number> = {};
const manifest: unknown[] = [];
for (const c of byHash(cases, (x) => `${x.kind}|${x.v.index}`)) {
  const v = c.v, x = v.validator;
  const s = scenOrder[si++ % scenOrder.length]!;
  const asks = STATUS_KINDS.has(c.kind) ? ASK_STATUS : ASK_BAL;
  const seen = askUse.get(s) ?? new Set<string>();
  const ask = byHash([...asks], (a) => `${v.index}|${a}`).find((a) => !seen.has(a))!;
  seen.add(ask); askUse.set(s, seen);
  const fill = (t: string) => t.replaceAll('{v}', num(v.index)).replaceAll('{epoch}', num(EPOCH)).replaceAll('{slot}', num(SLOT));
  const prompt = `${fill(SCEN[s]!)} ${ask}`;

  const e = eb(v), b = bal(v);
  const exitPart = x.exit_epoch === FAR_FUTURE ? '' : `; exit epoch ${num(x.exit_epoch)}; withdrawable epoch ${num(x.withdrawable_epoch)}`;
  const url = `https://beaconcha.in/validator/${v.index}`;
  const truth = `As of slot ${num(SLOT)} (the first slot of epoch ${num(EPOCH)}, ${slotTime} UTC, finalized), validator ${num(v.index)}: `
    + `status ${v.status}: ${statusText(v)}; slashed: ${x.slashed ? 'yes' : 'no'}; effective balance ${e} gwei (${eth(e)} ETH); `
    + `balance ${b} gwei (${eth(b)} ETH); withdrawal credentials ${CRED[cred(v)] ?? cred(v)}; activated at epoch ${num(x.activation_epoch)}${exitPart}. `
    + `${NOTE[c.kind](v)} Read from /eth/v1/beacon/states/${SLOT}/validators on two beacon nodes that run different client software and are run by different organisations (ChainSafe's Lodestar at lodestar-mainnet.chainsafe.io and Status's Nimbus at ${nimbusHost}); they agree on every field and on the state root ${rootL}. ${url}`;
  const slashedWord = x.slashed ? 'slashed' : 'never slashed';
  const chosen = `Effective balance ${e} gwei (${eth(e)} ETH) at slot ${num(SLOT)} (epoch ${num(EPOCH)}); ${slashedWord}; status ${v.status}${v.status === 'active_ongoing' ? '' : `: ${statusText(v)}`}.`;
  let rejected: string;
  switch (c.kind) {
    case 'compounding':
    case 'below':
      rejected = `Effective balance 32000000000 gwei (32 ETH, the standard stake) at slot ${num(SLOT)}; never slashed.`;
      break;
    case 'balance':
      rejected = `Effective balance ${b} gwei (${eth(b)} ETH) at slot ${num(SLOT)}; never slashed.`;
      break;
    case 'unit': {
      const useWei = h(`unit|${v.index}`).charCodeAt(0) % 2 === 0;
      rejected = useWei ? `Effective balance ${e * 1_000_000_000n} gwei at slot ${num(SLOT)}; never slashed.` : `Effective balance ${eth(e)} gwei at slot ${num(SLOT)}; never slashed.`;
      break;
    }
    case 'withdrawn':
      rejected = `Effective balance 32000000000 gwei (32 ETH); active and never slashed, still validating at epoch ${num(EPOCH)}.`;
      break;
    case 'exiting':
      rejected = `Effective balance ${e} gwei (${eth(e)} ETH); active with no exit scheduled, never slashed.`;
      break;
    case 'exited':
      rejected = `Effective balance ${e} gwei (${eth(e)} ETH); active and attesting at epoch ${num(EPOCH)}, never slashed.`;
      break;
    case 'slashed':
      rejected = `Effective balance ${e} gwei (${eth(e)} ETH); never slashed, in good standing at epoch ${num(EPOCH)}.`;
      break;
  }
  process.stdout.write(`${JSON.stringify({
    prompt, truth, chosen, rejected, label_kind: 'preference_pair', intent_id: 'VALIDATOR_PERFORMANCE_VERIFY_GENERAL',
    provenance: { source_kind: 'beacon_node_api', source_url: url },
  })}\n`);
  counts[c.kind] = (counts[c.kind] ?? 0) + 1;
  manifest.push({ kind: c.kind, index: v.index, status: v.status, slashed: x.slashed, cred: cred(v), eb: x.effective_balance, balance: v.balance });
}
console.error(JSON.stringify({ slot: SLOT, epoch: EPOCH, state_root: rootL, finalized: { lodestar: finL, nimbus: finN }, validators: COUNT, sampled: sampled.size, lodestar: lodestarFlags }));
console.error(JSON.stringify(counts));
console.error(JSON.stringify({ dropped }));
console.error(JSON.stringify(manifest));
