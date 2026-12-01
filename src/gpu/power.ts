/**
 * Telegraph Season II Mission 12 (Mining & Power): an hourly compute
 * allocation and curtailment workflow for the SIMULATED GPU fleet, on REAL
 * hourly electricity prices. Every hour's inputs (price, telemetry, any
 * Telegraph answer) are time-stamped and priced, and every decision is
 * reproducible from the stored inputs: decide() is pure, and each hourly
 * record carries the sha256 of the one before it (a hash chain).
 *
 * Prices: CAISO OASIS, day-ahead market (DAM) locational marginal price at
 * TH_NP15_GEN-APND, hourly, USD/MWh (oasis.caiso.com/oasisapi, query PRC_LMP,
 * version 12, CSV). Day-ahead prices are published the day before, so each
 * operating day's plan is made with prices known in advance.
 *
 * The decision, per Pacific operating day: inference is must-serve; the day's
 * deferrable batch work (the nightly evaluation, 48 GPU-hours, and the day's
 * share of the fine-tune) goes into that day's cheapest hours within the flex
 * pool's free GPUs; an hour is curtailed (no batch) if its price is above the
 * break-even at which a batch GPU-hour costs more in power than it is worth,
 * unless the deadline needs it. The recorded schedule (evaluation from 00:00,
 * fine-tune around the clock) is the baseline.
 */
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { canonicalJson } from '../shield/memo.js';
import { BATCH_VALUE_USD_PER_H100_HOUR, GPUS_PER_NODE, HOURS, NODES, SIM_COSTS, T0, dayOf, iso } from './fleet.js';
import { EVENTS } from './incidents.js';
import { hourRow } from './telemetry.js';

export const CAISO = {
  node: 'TH_NP15_GEN-APND',
  market: 'DAM',
  query: 'PRC_LMP',
  url: (startUtc: string, endUtc: string) => `https://oasis.caiso.com/oasisapi/SingleZip?resultformat=6&queryname=PRC_LMP&version=12&startdatetime=${startUtc}&enddatetime=${endUtc}&market_run_id=DAM&node=TH_NP15_GEN-APND`,
} as const;

export const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');

/** The single CSV inside an OASIS SingleZip reply (reads the zip's central directory; deflate or stored). */
export function unzipSingle(buf: Buffer): { name: string; data: Buffer } {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error('not a zip file');
  const cd = buf.readUInt32LE(eocd + 16);
  if (buf.readUInt32LE(cd) !== 0x02014b50) throw new Error('bad zip central directory');
  const method = buf.readUInt16LE(cd + 10), csize = buf.readUInt32LE(cd + 20), nlen = buf.readUInt16LE(cd + 28), local = buf.readUInt32LE(cd + 42);
  const name = buf.subarray(cd + 46, cd + 46 + nlen).toString('utf8');
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const raw = buf.subarray(start, start + csize);
  return { name, data: method === 0 ? Buffer.from(raw) : inflateRawSync(raw) };
}

export interface HourPrice { hour: number; utcStart: string; operatingDate: string; operatingHour: number; usdPerMwh: number }

/** Hourly LMP rows from an OASIS PRC_LMP CSV, aligned to the fleet's week (hour 0 = 24 Nov 2026 08:00 UTC). */
export function parseOasisCsv(csv: string): HourPrice[] {
  const lines = csv.trim().split(/\r?\n/);
  const head = lines[0]!.split(',');
  const col = (n: string) => { const i = head.indexOf(n); if (i < 0) throw new Error(`OASIS CSV has no ${n} column`); return i; };
  const [cs, cd, ch, ct, cm] = [col('INTERVALSTARTTIME_GMT'), col('OPR_DT'), col('OPR_HR'), col('LMP_TYPE'), col('MW')];
  const out: HourPrice[] = [];
  for (const l of lines.slice(1)) {
    const f = l.split(',');
    if (f[ct] !== 'LMP') continue;
    const t = Date.parse(f[cs]!) / 1000;
    const hour = Math.round((t - T0) / 3600);
    if (hour < 0 || hour >= HOURS) continue;
    out.push({ hour, utcStart: iso(t), operatingDate: f[cd]!, operatingHour: Number(f[ch]), usdPerMwh: Number(f[cm]) });
  }
  out.sort((a, b) => a.hour - b.hour);
  if (out.length !== HOURS || out.some((p, i) => p.hour !== i)) throw new Error(`expected ${HOURS} hourly prices, got ${out.length}`);
  return out;
}

/** One hour's inputs, as stored. */
export interface HourInput {
  hour: number;
  utcStart: string;
  price: { usdPerMwh: number; source: string; file: string; fileSha256: string; fetchedAt: string; costUsd: 0 };
  /** From the (SIMULATED) DCGM rollup and the watch's resolution timeline */
  telemetry: {
    /** Measured board power of the GPUs serving inference this hour, W (DCGM_FI_DEV_POWER_USAGE sums) */
    inferenceBoardW: number;
    /** Flex-pool H100s free for batch this hour (16 minus GPUs held, out of service or lent to inference) */
    flexFree: number;
    heldByStrandedJob: number;
    lentToInference: number;
    outOfService: number;
    /** Fine-tune work per GPU-hour (1 = mixed precision on healthy NVLink) */
    finetuneEfficiency: number;
    source: string;
  };
  /** A Telegraph answer bought for this hour, if any */
  telegraph: { intent: string; params: Record<string, unknown>; usdPerMwh: number | null; minerName: string | null; receipt: string | null; signal: string | null; costUsd: number | null; askedAt: string; agreesWithOasis: boolean | null } | null;
}

export interface Params {
  /** Batch evaluation GPU-hours due by the end of each Pacific day */
  evalGpuHoursPerDay: number;
  /** Fine-tune work (mixed-precision GPU-hours) due each Pacific day */
  finetuneWorkPerDay: number;
  /** Board power of an H100 running batch, W (from the simulated DCGM rollup) */
  batchBoardW: number;
  /** Board power of an idle H100, W */
  idleBoardW: number;
  serverOverhead: number;
  pue: number;
  /** What a batch GPU-hour is worth, USD */
  batchValueUsd: number;
}

export const DEFAULT_PARAMS: Params = {
  evalGpuHoursPerDay: 48, finetuneWorkPerDay: 192, batchBoardW: 656, idleBoardW: 70,
  serverOverhead: SIM_COSTS.serverOverhead, pue: SIM_COSTS.pue, batchValueUsd: BATCH_VALUE_USD_PER_H100_HOUR,
};

/** Facility kWh per GPU-hour for a board power. */
const facilityKwh = (boardW: number, p: Params) => (boardW * (1 + p.serverOverhead) * p.pue) / 1000;

/** Price (USD/MWh) above which one batch GPU-hour costs more in power than it is worth. */
export function breakEvenUsdPerMwh(p: Params): number {
  return Math.round((p.batchValueUsd / (facilityKwh(p.batchBoardW, p) - facilityKwh(p.idleBoardW, p))) * 1000);
}

export interface HourDecision { batchGpus: number; evalGpuHours: number; finetuneGpuHours: number; idleFlexGpus: number; curtailed: boolean; why: string }
export interface Schedule { decisions: HourDecision[]; shortfall: Array<{ day: number; gpuHours: number }> }

/**
 * The allocator. Pure: the same inputs and params give the same schedule.
 * Per Pacific day: work needed = evaluation + the day's fine-tune share
 * (scaled up while fine-tune efficiency is below 1). Hours are filled
 * cheapest first (ties: earlier hour), each up to its free flex GPUs; hours
 * above the break-even price are used only if the deadline needs them.
 */
export function decide(inputs: HourInput[], p: Params = DEFAULT_PARAMS): Schedule {
  const be = breakEvenUsdPerMwh(p);
  const decisions: HourDecision[] = inputs.map(() => ({ batchGpus: 0, evalGpuHours: 0, finetuneGpuHours: 0, idleFlexGpus: 0, curtailed: false, why: '' }));
  const shortfall: Schedule['shortfall'] = [];
  for (let d = 0; d * 24 < inputs.length; d++) {
    const hours = inputs.filter((x) => dayOf(x.hour) === d);
    const order = [...hours].sort((a, b) => a.price.usdPerMwh - b.price.usdPerMwh || a.hour - b.hour);
    let evalLeft = p.evalGpuHoursPerDay, ftWorkLeft = p.finetuneWorkPerDay;
    const needGpuHours = () => evalLeft + ftWorkLeft;
    const passes: Array<(x: HourInput) => boolean> = [(x) => x.price.usdPerMwh <= be, () => true];
    for (const pass of passes) {
      for (const x of order) {
        if (!pass(x)) continue;
        const dec = decisions[x.hour]!;
        let free = x.telemetry.flexFree - dec.batchGpus;
        if (free <= 0 || needGpuHours() <= 1e-9) continue;
        const e = Math.min(evalLeft, free); evalLeft -= e; free -= e; dec.evalGpuHours += e;
        const ftGpus = Math.min(free, Math.ceil(ftWorkLeft / x.telemetry.finetuneEfficiency - 1e-9));
        const ftDone = Math.min(ftWorkLeft, ftGpus * x.telemetry.finetuneEfficiency);
        ftWorkLeft -= ftDone; dec.finetuneGpuHours += ftGpus;
        dec.batchGpus = dec.evalGpuHours + dec.finetuneGpuHours;
        dec.why = x.price.usdPerMwh > be ? `above break-even ${be} USD/MWh but needed for the day's deadline` : `among the day's cheapest hours (${x.price.usdPerMwh} USD/MWh)`;
      }
    }
    for (const x of hours) {
      const dec = decisions[x.hour]!;
      dec.idleFlexGpus = Math.max(0, x.telemetry.flexFree - dec.batchGpus);
      if (dec.batchGpus === 0) { dec.curtailed = x.price.usdPerMwh > be; dec.why = dec.curtailed ? `curtailed: price above break-even ${be} USD/MWh` : 'no batch needed: the day\'s work fits in cheaper hours'; }
    }
    const left = evalLeft + (ftWorkLeft > 1e-9 ? ftWorkLeft : 0);
    if (left > 1e-9) shortfall.push({ day: d, gpuHours: Math.round(left * 100) / 100 });
  }
  return { decisions, shortfall };
}

/** The recorded baseline: evaluation on the free flex GPUs from 00:00 Pacific until done, fine-tune on 8 GPUs around the clock. */
export function baseline(inputs: HourInput[], p: Params = DEFAULT_PARAMS): Schedule {
  const decisions: HourDecision[] = [];
  const shortfall: Schedule['shortfall'] = [];
  let evalLeft = 0, ftLeft = 0, day = -1;
  for (const x of inputs) {
    if (dayOf(x.hour) !== day) { if (day >= 0 && evalLeft + ftLeft > 1e-9) shortfall.push({ day, gpuHours: Math.round((evalLeft + ftLeft) * 100) / 100 }); day = dayOf(x.hour); evalLeft = p.evalGpuHoursPerDay; ftLeft = p.finetuneWorkPerDay; }
    let free = x.telemetry.flexFree;
    const ftGpus = Math.min(free, 8, Math.ceil(ftLeft / x.telemetry.finetuneEfficiency - 1e-9));
    ftLeft = Math.max(0, ftLeft - ftGpus * x.telemetry.finetuneEfficiency); free -= ftGpus;
    const e = Math.min(evalLeft, free); evalLeft -= e; free -= e;
    decisions.push({ batchGpus: ftGpus + e, evalGpuHours: e, finetuneGpuHours: ftGpus, idleFlexGpus: free, curtailed: false, why: 'recorded schedule' });
  }
  if (evalLeft + ftLeft > 1e-9) shortfall.push({ day, gpuHours: Math.round((evalLeft + ftLeft) * 100) / 100 });
  return { decisions, shortfall };
}

export interface HourRecord {
  hour: number; utcStart: string; inputs: HourInput; inputsSha256: string;
  decision: HourDecision; energy: { facilityKwh: number; costUsd: number };
  baseline: { batchGpus: number; facilityKwh: number; costUsd: number };
  prevSha256: string; sha256: string;
}

function energyOf(x: HourInput, d: HourDecision, p: Params): { facilityKwh: number; costUsd: number } {
  // flex pool: batch GPUs, idle free GPUs, GPUs lent to inference (at batch power), held or out-of-service GPUs (idle power)
  const boardW = x.telemetry.inferenceBoardW + d.batchGpus * p.batchBoardW + d.idleFlexGpus * p.idleBoardW + x.telemetry.lentToInference * p.batchBoardW + (16 - x.telemetry.flexFree - x.telemetry.lentToInference) * p.idleBoardW;
  const kwh = (boardW * (1 + p.serverOverhead) * p.pue) / 1000;
  return { facilityKwh: Math.round(kwh * 1000) / 1000, costUsd: Math.round(kwh * x.price.usdPerMwh * 10) / 10000 };
}

/** The hourly evidence chain: inputs, their hash, the decision, its energy cost, the baseline, and the chain hash. */
export function records(inputs: HourInput[], p: Params = DEFAULT_PARAMS): { records: HourRecord[]; schedule: Schedule; base: Schedule } {
  const schedule = decide(inputs, p), base = baseline(inputs, p);
  let prev = '0'.repeat(64);
  const out: HourRecord[] = inputs.map((x, i) => {
    const d = schedule.decisions[i]!, b = base.decisions[i]!;
    const be = energyOf(x, b, p);
    const body = { hour: x.hour, utcStart: x.utcStart, inputs: x, inputsSha256: sha256(canonicalJson(x)), decision: d, energy: energyOf(x, d, p), baseline: { batchGpus: b.batchGpus, ...be }, prevSha256: prev };
    const h = sha256(canonicalJson(body));
    prev = h;
    return { ...body, sha256: h };
  });
  return { records: out, schedule, base };
}

/** Re-derive every decision from the stored inputs and check the chain. */
export function verifyChain(recs: HourRecord[], p: Params = DEFAULT_PARAMS): { ok: boolean; firstBad: number | null } {
  const again = records(recs.map((r) => r.inputs), p).records;
  for (let i = 0; i < recs.length; i++) if (again[i]!.sha256 !== recs[i]!.sha256) return { ok: false, firstBad: i };
  return { ok: true, firstBad: null };
}

export function summarise(recs: HourRecord[], schedule: Schedule, base: Schedule, p: Params = DEFAULT_PARAMS) {
  const sum = (f: (r: HourRecord) => number) => Math.round(recs.reduce((t, r) => t + f(r), 0) * 100) / 100;
  const prices = recs.map((r) => r.inputs.price.usdPerMwh);
  const batchCost = (pick: (r: HourRecord) => number) => Math.round(recs.reduce((t, r) => t + pick(r) * facilityKwh(p.batchBoardW - p.idleBoardW, p) * r.inputs.price.usdPerMwh / 1000, 0) * 100) / 100;
  return {
    hours: recs.length,
    price: { min: Math.min(...prices), max: Math.max(...prices), mean: Math.round((prices.reduce((a, b) => a + b, 0) / prices.length) * 100) / 100 },
    breakEvenUsdPerMwh: breakEvenUsdPerMwh(p),
    hoursAboveBreakEven: prices.filter((x) => x > breakEvenUsdPerMwh(p)).length,
    curtailedHours: schedule.decisions.filter((d) => d.curtailed).length,
    batchGpuHours: { decided: sum((r) => r.decision.batchGpus), baseline: sum((r) => r.baseline.batchGpus) },
    shortfall: { decided: schedule.shortfall, baseline: base.shortfall },
    fleetEnergy: { facilityMwh: Math.round(sum((r) => r.energy.facilityKwh)) / 1000, costUsd: sum((r) => r.energy.costUsd), baselineMwh: Math.round(sum((r) => r.baseline.facilityKwh)) / 1000, baselineCostUsd: sum((r) => r.baseline.costUsd) },
    batchIncrementalEnergyCostUsd: { decided: batchCost((r) => r.decision.batchGpus), baseline: batchCost((r) => r.baseline.batchGpus) },
    meanPricePaidForBatch: {
      decided: Math.round((recs.reduce((t, r) => t + r.decision.batchGpus * r.inputs.price.usdPerMwh, 0) / Math.max(1, sum((r) => r.decision.batchGpus))) * 100) / 100,
      baseline: Math.round((recs.reduce((t, r) => t + r.baseline.batchGpus * r.inputs.price.usdPerMwh, 0) / Math.max(1, sum((r) => r.baseline.batchGpus))) * 100) / 100,
    },
    perDay: Array.from({ length: Math.ceil(recs.length / 24) }, (_, d) => {
      const rs = recs.filter((r) => dayOf(r.hour) === d);
      const cost = (pick: (r: HourRecord) => number) => Math.round(rs.reduce((t, r) => t + pick(r) * facilityKwh(p.batchBoardW - p.idleBoardW, p) * r.inputs.price.usdPerMwh / 1000, 0) * 100) / 100;
      const gh = (pick: (r: HourRecord) => number) => rs.reduce((t, r) => t + pick(r), 0);
      const mp = (pick: (r: HourRecord) => number) => Math.round((rs.reduce((t, r) => t + pick(r) * r.inputs.price.usdPerMwh, 0) / Math.max(1, gh(pick))) * 100) / 100;
      const sd = schedule.shortfall.find((x) => x.day === d)?.gpuHours ?? 0, sb = base.shortfall.find((x) => x.day === d)?.gpuHours ?? 0;
      return {
        day: d, operatingDate: rs[0]?.inputs.price.source.match(/operating day (\S+)/)?.[1] ?? null,
        priceMin: Math.min(...rs.map((r) => r.inputs.price.usdPerMwh)), priceMax: Math.max(...rs.map((r) => r.inputs.price.usdPerMwh)),
        decided: { batchGpuHours: gh((r) => r.decision.batchGpus), batchEnergyUsd: cost((r) => r.decision.batchGpus), meanPrice: mp((r) => r.decision.batchGpus), shortfallGpuHours: sd },
        baseline: { batchGpuHours: gh((r) => r.baseline.batchGpus), batchEnergyUsd: cost((r) => r.baseline.batchGpus), meanPrice: mp((r) => r.baseline.batchGpus), shortfallGpuHours: sb },
        comparable: sd === 0 && sb === 0,
      };
    }),
    chainHead: recs.at(-1)?.sha256 ?? null,
  };
}

/**
 * Build the week's hourly inputs: OASIS prices, the fleet's measured inference
 * power (SIMULATED DCGM), and the flex pool's state under the watch's
 * resolution timeline (when each incident was resolved, by incident id).
 */
export function buildInputs(prices: HourPrice[], file: { name: string; sha256: string; fetchedAt: string }, resolvedAt: Record<string, number>, telegraph: Map<number, NonNullable<HourInput['telegraph']>> = new Map()): HourInput[] {
  const ev = (id: string) => EVENTS.find((e) => e.id === id)!;
  const res = (id: string) => resolvedAt[id] ?? ev(id).end;
  const inferenceNodes = NODES.filter((n) => n.workload !== 'finetune' && n.workload !== 'flex');
  return prices.map((pr) => {
    const h = pr.hour;
    let inferenceBoardW = 0;
    for (const n of inferenceNodes) for (let g = 0; g < GPUS_PER_NODE; g++) inferenceBoardW += hourRow(n.name, g, h).power ?? 0;
    const held = h >= ev('G05').start && h < res('G05') ? 8 : 0;
    let lent = 0, out = 0, eff = 1;
    if (h >= res('G01')) lent += 4; // the failed replica re-homed on the flex pool until the RMA returns
    if (h >= res('G02')) lent += 4;
    if (h >= res('G04') && h < ev('G04').end) lent += 2; // the chat service scaled out onto the flex pool for the surge
    if (h >= ev('B1').start && h < ev('B1').end) out += 8; // scheduled burn-in
    if (h >= res('G08')) out += 2; // NVLink pair drained for support
    if (h >= ev('G06').start && h < res('G06')) eff /= 3; // fine-tune without mixed precision
    if (h >= ev('G08').start && h < res('G08')) eff *= 0.6; // fine-tune over a faulty NVLink
    const flexFree = Math.max(0, 16 - held - lent - out);
    return {
      hour: h, utcStart: pr.utcStart,
      price: { usdPerMwh: pr.usdPerMwh, source: `CAISO OASIS ${CAISO.query} ${CAISO.market} ${CAISO.node}, operating day ${pr.operatingDate} hour ${pr.operatingHour}`, file: file.name, fileSha256: file.sha256, fetchedAt: file.fetchedAt, costUsd: 0 },
      telemetry: { inferenceBoardW: Math.round(inferenceBoardW), flexFree, heldByStrandedJob: held, lentToInference: lent, outOfService: out, finetuneEfficiency: Math.round(eff * 10000) / 10000, source: 'SIMULATED DCGM_FI_DEV_POWER_USAGE hourly means (inference nodes) and the watch\'s incident resolution times' },
      telegraph: telegraph.get(h) ?? null,
    };
  });
}
