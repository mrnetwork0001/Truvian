/**
 * SIMULATED GPU telemetry in NVIDIA DCGM field names, 15-minute samples, for
 * the fleet's week, with the incidents in incidents.ts injected. Deterministic.
 *
 * Field names are DCGM's (as dcgm-exporter 4.4.1-4.6.0 exports them in
 * etc/default-counters.csv; DCGM_FI_PROF_SM_ACTIVE and DCGM_FI_PROF_NVLINK_TX_BYTES
 * are DCGM profiling fields commented out in that default file). Units follow
 * that file: utilisation in %, framebuffer in MiB, temperature in C, power in W,
 * SM clock in MHz, PROF_* activity as ratios 0..1, PCIe and NVLink in bytes/s.
 * DCGM_FI_DEV_XID_ERRORS carries the Xid code in the sample where it occurred
 * and 0 otherwise. A GPU that has fallen off the bus reports nothing (null).
 *
 * The serving metrics (tokens/s, p95 latency, KV cache use, queue) are NOT
 * DCGM: they stand for the inference server's own metrics, simulated too.
 */
import { GPU_LABEL, FB_MIB, MAX_POWER_W, NODES, GPUS_PER_NODE, SAMPLES, SAMPLE_S, SERVICE, T0, WINDOW_H, iso, loadAt, rng, seedOf, type ServiceId } from './fleet.js';
import { CHANGES, EVENTS, REPLICA_OF, type GpuEvent } from './incidents.js';

export const FIELDS = [
  'DCGM_FI_DEV_GPU_UTIL', 'DCGM_FI_DEV_FB_USED', 'DCGM_FI_DEV_FB_FREE', 'DCGM_FI_DEV_GPU_TEMP', 'DCGM_FI_DEV_POWER_USAGE', 'DCGM_FI_DEV_SM_CLOCK',
  'DCGM_FI_DEV_XID_ERRORS', 'DCGM_FI_DEV_PCIE_REPLAY_COUNTER', 'DCGM_FI_DEV_UNCORRECTABLE_REMAPPED_ROWS', 'DCGM_FI_DEV_ROW_REMAP_FAILURE',
  'DCGM_FI_PROF_GR_ENGINE_ACTIVE', 'DCGM_FI_PROF_SM_ACTIVE', 'DCGM_FI_PROF_PIPE_TENSOR_ACTIVE', 'DCGM_FI_PROF_DRAM_ACTIVE', 'DCGM_FI_PROF_PCIE_RX_BYTES', 'DCGM_FI_PROF_NVLINK_TX_BYTES',
] as const;
export type Field = (typeof FIELDS)[number];
export type Series = Record<Field, Array<number | null>>;

export interface ServingSeries { service: ServiceId; demandTokPerSec: number[]; tokPerSec: number[]; p95Ms: number[]; kvCacheUsage: number[]; queueDepth: number[] }

export interface Fleet {
  simulated: string;
  start: string;
  sampleSeconds: number;
  gpus: Map<string, Series>;
  serving: ServingSeries[];
  /** ft-legal-v2 training throughput, samples/s (NOT DCGM) */
  finetuneSamplesPerSec: number[];
}

const r = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const hourOf = (i: number) => (i * SAMPLE_S) / 3600;
const active = (e: GpuEvent, h: number) => h >= e.start && h < e.end;
/** Hours since the event started (0 at onset) */
const since = (e: GpuEvent, h: number) => h - e.start;

/** Flex pool schedule as recorded: nightly evaluation from 00:00 PST until 48 GPU-hours are done (6 h on 8 GPUs). */
export const FLEX_EVAL_HOURS = [0, 6] as const;
function flexBusy(h: number): boolean {
  const ph = ((h % 24) + 24) % 24;
  return ph >= FLEX_EVAL_HOURS[0] && ph < FLEX_EVAL_HOURS[1];
}

function newSeries(): Series {
  return Object.fromEntries(FIELDS.map((f) => [f, new Array<number | null>(SAMPLES).fill(0)])) as Series;
}

let cache: Fleet | null = null;

export function buildFleet(): Fleet {
  if (cache) return cache;
  const gpus = new Map<string, Series>();
  const serving: ServingSeries[] = [];
  const ftRate: number[] = new Array(SAMPLES).fill(0);

  // serving first: replicas down and surges shape both serving and GPU load
  const replicasUp = (node: string, i: number): number => {
    const h = hourOf(i);
    let up = 2;
    for (const e of EVENTS) if (e.node === node && active(e, h) && (e.effect.kind === 'off_bus' || e.effect.kind === 'dbe' || e.effect.kind === 'xid13_loop')) up -= 1;
    return Math.max(0, up);
  };
  for (const svc of Object.keys(SERVICE) as ServiceId[]) {
    const S = SERVICE[svc];
    const R = rng(seedOf('serving', svc));
    const s: ServingSeries = { service: svc, demandTokPerSec: [], tokPerSec: [], p95Ms: [], kvCacheUsage: [], queueDepth: [] };
    for (let i = 0; i < SAMPLES; i++) {
      const h = hourOf(i);
      let demand = loadAt(h, svc) * S.replicas * S.tokPerSecPerReplica * 0.8 * (0.96 + R() * 0.08);
      let capacity = S.replicas * S.tokPerSecPerReplica;
      if (svc === 'llm70b') capacity = (replicasUp('h100-01', i) + replicasUp('h100-02', i)) * S.tokPerSecPerReplica;
      for (const e of EVENTS) {
        if (!active(e, h)) continue;
        if (e.effect.kind === 'kv_pressure' && svc === 'llm8b') demand *= e.effect.surge;
        if (e.effect.kind === 'thermal' && svc === 'llm70b') capacity -= 2 * S.tokPerSecPerReplica * 0.22 * Math.min(1, since(e, h) / 2);
        if (e.effect.kind === 'cpu_bound' && svc === 'embed') capacity *= 0.4;
      }
      const rho = demand / Math.max(1, capacity);
      const served = Math.min(demand, capacity);
      s.demandTokPerSec.push(Math.round(demand));
      s.tokPerSec.push(Math.round(served));
      s.kvCacheUsage.push(r(Math.min(1, 0.15 + 0.8 * rho), 3));
      s.queueDepth.push(rho > 0.95 ? Math.round((rho - 0.95) * 400) : 0);
      s.p95Ms.push(Math.round(S.baseP95Ms * (rho < 0.97 ? 1 / (1 - 0.6 * rho) : 2.5 + (rho - 0.97) * 30) * (0.95 + R() * 0.1)));
    }
    serving.push(s);
  }
  const svcLoad = (svc: ServiceId, i: number) => {
    const s = serving.find((x) => x.service === svc)!;
    const S = SERVICE[svc];
    return Math.min(1, s.tokPerSec[i]! / (S.replicas * S.tokPerSecPerReplica));
  };

  for (const n of NODES) {
    const fb = FB_MIB[n.model === 'H100 SXM' ? 'H100 SXM' : 'L40S'];
    const pmax = MAX_POWER_W[n.model];
    const h100 = n.model === 'H100 SXM';
    for (let g = 0; g < GPUS_PER_NODE; g++) {
      const R = rng(seedOf('dcgm', n.name, g));
      const S = newSeries();
      let pcie = Math.floor(R() * 20), remap = 0;
      for (let i = 0; i < SAMPLES; i++) {
        const h = hourOf(i);
        const evs = EVENTS.filter((e) => e.node === n.name && active(e, h));
        const mine = (e: GpuEvent) => e.gpus.includes(g);
        const jitter = () => 0.97 + R() * 0.06;
        // baseline by workload
        let util = 0, used = 500, tensor = 0, sm = 0, dram = 0, power = h100 ? 70 : 35, temp = 30, clock = h100 ? 345 : 210, pcieRx = 1e7, nvlink = 0, xid = 0;
        const busy = (u: number, t: number, s: number, d: number, frac: number, fbUsed: number, nv: number, prx: number) => {
          util = u; tensor = t; sm = s; dram = d; used = fbUsed; nvlink = nv; pcieRx = prx;
          power = (h100 ? 70 : 35) + (pmax - (h100 ? 70 : 35)) * frac;
          temp = 32 + 38 * frac; clock = h100 ? 1980 : 2520;
        };
        if (n.workload === 'llm70b' || n.workload === 'llm8b' || n.workload === 'embed') {
          const svc: ServiceId = n.workload === 'llm70b' ? 'llm70b' : n.workload === 'llm8b' ? 'llm8b' : 'embed';
          const L = svcLoad(svc, i);
          if (svc === 'embed') busy(20 + 55 * L, 0.1 + 0.3 * L, 0.2 + 0.5 * L, 0.15 + 0.4 * L, 0.25 + 0.55 * L, 12000, 0, 1.5e9 * L + 2e8);
          else busy(28 + 66 * L, 0.08 + 0.4 * L, 0.3 + 0.6 * L, 0.2 + 0.55 * L, 0.25 + 0.7 * L, Math.round(fb * 0.9), svc === 'llm70b' ? 45e9 * L : 0, 1.2e9 * L + 1e8);
        } else if (n.workload === 'finetune') {
          busy(98, 0.46, 0.92, 0.62, 0.93, 76000, 120e9, 2.5e9);
        } else if (n.workload === 'flex' && flexBusy(h)) {
          busy(96, 0.42, 0.88, 0.58, 0.9, 64000, 80e9, 2e9);
        }
        // incident effects
        for (const e of evs) {
          const k = e.effect.kind;
          if (k === 'fp32') { tensor = 0.03; sm = 0.91; util = 97; power = 70 + (pmax - 70) * 0.72; temp = 32 + 38 * 0.72; dram = 0.5; }
          if (k === 'off_bus' && (mine(e) || REPLICA_OF(e.gpus[0]!).includes(g))) {
            if (mine(e)) { if (since(e, h) < 0.25) xid = 79; else util = NaN; }
            else { util = 0; tensor = 0; sm = 0; dram = 0; nvlink = 0; pcieRx = 1e7; power = h100 ? 75 : 35; temp = 33; clock = 345; }
          }
          if (k === 'dbe' && REPLICA_OF(e.gpus[0]!).includes(g)) {
            util = 0; tensor = 0; sm = 0; dram = 0; nvlink = 0; pcieRx = 1e7; power = 75; temp = 33; clock = 345;
            if (mine(e) && since(e, h) < 0.25) { xid = 48; remap = 1; }
            if (mine(e) && since(e, h) >= 0.25 && since(e, h) < 0.5) xid = 64;
          }
          if (k === 'thermal') { const x = Math.min(1, since(e, h) / 2); temp = Math.round(temp + (e.effect.peakC - temp) * x); clock = Math.round(1980 - 520 * x); power = Math.round(power * (1 - 0.18 * x)); }
          if (k === 'kv_pressure') { util = 97; sm = 0.93; tensor = 0.5; dram = 0.8; power = 35 + (pmax - 35) * 0.95; temp = 32 + 38 * 0.95; }
          if (k === 'zombie') { util = 0; tensor = 0; sm = 0; dram = 0; nvlink = 0; pcieRx = 1e7; used = 62000; power = 72; temp = 31; clock = 345; }
          if (k === 'cpu_bound') { const wave = 0.5 + 0.5 * Math.sin(i * 1.7 + g); util = 15 + 40 * wave; tensor = 0.03 + 0.12 * wave; sm = 0.1 + 0.3 * wave; dram = 0.08 + 0.2 * wave; pcieRx = 2.5e8 + 3e8 * wave; power = 35 + (pmax - 35) * (0.15 + 0.3 * wave); temp = 32 + 38 * (0.15 + 0.3 * wave); used = 14000; }
          if (k === 'nvlink') { if (mine(e)) { nvlink = 4e9; if (since(e, h) < 0.25 || (since(e, h) * 4) % 24 === 0) xid = 74; } else nvlink *= 0.6; util = Math.min(util, 88); sm *= 0.62; tensor *= 0.62; power *= 0.85; }
          if (k === 'xid13_loop' && mine(e)) { const step = Math.round(since(e, h) * 4); util = step % 3 === 0 ? 35 : 4; tensor = util > 10 ? 0.1 : 0; sm = util / 100; power = 70 + (pmax - 70) * (util / 120); temp = 33 + util / 4; if (step % 3 === 1) xid = 13; nvlink = 0; }
          if (k === 'pcie_replay' && mine(e)) pcie += 30 + Math.floor(R() * 40);
          if (k === 'burn_in') { util = 100; tensor = 0.85; sm = 0.99; dram = 0.9; power = 695; temp = 84; clock = 1980; used = 70000; }
          if (k === 'cordoned' && mine(e)) { util = 0; tensor = 0; sm = 0; dram = 0; used = 0; power = 35; temp = 29; clock = 210; pcieRx = 0; }
          if (k === 'xid43' && mine(e)) xid = 43;
        }
        const unreachable = Number.isNaN(util);
        const set = (f: Field, v: number | null) => { S[f][i] = v; };
        if (unreachable) { for (const f of FIELDS) set(f, null); continue; }
        set('DCGM_FI_DEV_GPU_UTIL', Math.max(0, Math.min(100, Math.round(util * jitter()))));
        set('DCGM_FI_DEV_FB_USED', Math.round(used));
        set('DCGM_FI_DEV_FB_FREE', Math.round(fb - used));
        set('DCGM_FI_DEV_GPU_TEMP', Math.round(temp + (R() - 0.5) * 2));
        set('DCGM_FI_DEV_POWER_USAGE', r(Math.min(pmax, power * jitter()), 1));
        set('DCGM_FI_DEV_SM_CLOCK', Math.round(clock));
        set('DCGM_FI_DEV_XID_ERRORS', xid);
        set('DCGM_FI_DEV_PCIE_REPLAY_COUNTER', pcie);
        set('DCGM_FI_DEV_UNCORRECTABLE_REMAPPED_ROWS', remap);
        set('DCGM_FI_DEV_ROW_REMAP_FAILURE', remap && EVENTS.some((e) => e.effect.kind === 'dbe' && e.node === n.name && e.gpus.includes(g) && h >= e.start + 0.25) ? 1 : 0);
        set('DCGM_FI_PROF_GR_ENGINE_ACTIVE', r(Math.min(1, (util / 100) * jitter()), 3));
        set('DCGM_FI_PROF_SM_ACTIVE', r(Math.min(1, sm * jitter()), 3));
        set('DCGM_FI_PROF_PIPE_TENSOR_ACTIVE', r(Math.min(1, tensor * jitter()), 3));
        set('DCGM_FI_PROF_DRAM_ACTIVE', r(Math.min(1, dram * jitter()), 3));
        set('DCGM_FI_PROF_PCIE_RX_BYTES', Math.round(pcieRx * jitter()));
        set('DCGM_FI_PROF_NVLINK_TX_BYTES', Math.round(nvlink * jitter()));
      }
      gpus.set(`${n.name}/${g}`, S);
    }
  }
  // fine-tune throughput (NOT DCGM): 1,000 samples/s with mixed precision, a third without, slower over a faulty NVLink
  for (let i = 0; i < SAMPLES; i++) {
    const h = hourOf(i);
    let rate = 1000;
    for (const e of EVENTS) if (e.node === 'h100-03' && active(e, h)) { if (e.effect.kind === 'fp32') rate /= 3; if (e.effect.kind === 'nvlink') rate *= 0.6; }
    ftRate[i] = Math.round(rate);
  }
  cache = { simulated: GPU_LABEL, start: iso(T0), sampleSeconds: SAMPLE_S, gpus, serving, finetuneSamplesPerSec: ftRate };
  return cache;
}

// ---------------------------------------------------------------------------
// Views: Prometheus exposition (as dcgm-exporter serves it), hourly rollups, case files
// ---------------------------------------------------------------------------

/** One scrape of a node in dcgm-exporter's Prometheus text format, at sample i. Labels: gpu, UUID, Hostname, modelName. */
export function scrape(node: string, i: number): string {
  const f = buildFleet();
  const n = NODES.find((x) => x.name === node)!;
  const lines: string[] = [`# SIMULATED (${GPU_LABEL}); scrape at ${iso(T0 + i * SAMPLE_S)}`];
  for (const field of FIELDS) {
    lines.push(`# TYPE ${field} ${/COUNTER|REMAPPED_ROWS/.test(field) ? 'counter' : 'gauge'}`);
    for (let g = 0; g < GPUS_PER_NODE; g++) {
      const v = f.gpus.get(`${node}/${g}`)![field][i];
      if (v === null || v === undefined) continue; // an unreachable GPU exports nothing
      const uuid = `GPU-${seedOf(node, g).toString(16).padStart(8, '0')}-sim0-0000-0000-${String(g).padStart(12, '0')}`;
      lines.push(`${field}{gpu="${g}",UUID="${uuid}",Hostname="${node}",modelName="NVIDIA ${n.model}"} ${v}`);
    }
  }
  return lines.join('\n') + '\n';
}

export interface HourRow { hour: number; at: string; util: number | null; fbPct: number | null; temp: number | null; power: number | null; smClock: number | null; tensor: number | null; sm: number | null; dram: number | null; pcieRxGBs: number | null; nvlinkGBs: number | null; xids: number[]; pcieReplayDelta: number | null; remapUncorr: number | null; remapFailure: number | null; reporting: number }

/** Hourly rollup of one GPU (means; max for temperature; Xids seen; counter deltas). */
export function hourRow(node: string, g: number, hour: number): HourRow {
  const S = buildFleet().gpus.get(`${node}/${g}`)!;
  const per = 3600 / SAMPLE_S, a = hour * per, b = a + per;
  const vals = (f: Field) => S[f].slice(a, b).filter((x): x is number => x !== null);
  const mean = (f: Field, d = 1) => { const v = vals(f); return v.length ? r(v.reduce((x, y) => x + y, 0) / v.length, d) : null; };
  const max = (f: Field) => { const v = vals(f); return v.length ? Math.max(...v) : null; };
  const fbTotal = FB_MIB[node.startsWith('h100') ? 'H100 SXM' : 'L40S'];
  const fbUsed = mean('DCGM_FI_DEV_FB_USED', 0);
  const prev = S.DCGM_FI_DEV_PCIE_REPLAY_COUNTER.slice(0, a).filter((x): x is number => x !== null).at(-1);
  const lastPcie = vals('DCGM_FI_DEV_PCIE_REPLAY_COUNTER').at(-1);
  const rx = mean('DCGM_FI_PROF_PCIE_RX_BYTES', 0), nv = mean('DCGM_FI_PROF_NVLINK_TX_BYTES', 0);
  return {
    hour, at: iso(T0 + hour * 3600), util: mean('DCGM_FI_DEV_GPU_UTIL'), fbPct: fbUsed === null ? null : r((fbUsed / fbTotal) * 100, 1), temp: max('DCGM_FI_DEV_GPU_TEMP'), power: mean('DCGM_FI_DEV_POWER_USAGE', 0),
    smClock: mean('DCGM_FI_DEV_SM_CLOCK', 0), tensor: mean('DCGM_FI_PROF_PIPE_TENSOR_ACTIVE', 2), sm: mean('DCGM_FI_PROF_SM_ACTIVE', 2), dram: mean('DCGM_FI_PROF_DRAM_ACTIVE', 2),
    pcieRxGBs: rx === null ? null : r(rx / 1e9, 2), nvlinkGBs: nv === null ? null : r(nv / 1e9, 1),
    xids: [...new Set(vals('DCGM_FI_DEV_XID_ERRORS').filter((x) => x !== 0))],
    pcieReplayDelta: lastPcie === undefined ? null : lastPcie - (prev ?? lastPcie), remapUncorr: max('DCGM_FI_DEV_UNCORRECTABLE_REMAPPED_ROWS'), remapFailure: max('DCGM_FI_DEV_ROW_REMAP_FAILURE'),
    reporting: vals('DCGM_FI_DEV_GPU_UTIL').length,
  };
}

/** The whole week, hourly, per GPU: what gpu/data/dcgm_hourly.json holds. */
export function hourlyFleet(): Record<string, HourRow[]> {
  const out: Record<string, HourRow[]> = {};
  for (const n of NODES) for (let g = 0; g < GPUS_PER_NODE; g++) out[`${n.name}/${g}`] = Array.from({ length: 168 }, (_, h) => hourRow(n.name, g, h));
  return out;
}

/** Serving metrics per hour for a service (NOT DCGM). */
export function servingHour(svc: ServiceId, hour: number): { demandTokPerSec: number; tokPerSec: number; p95MsMax: number; kvCacheMax: number; queueMax: number; sloP95Ms: number } {
  const s = buildFleet().serving.find((x) => x.service === svc)!;
  const per = 3600 / SAMPLE_S, a = hour * per, b = a + per;
  const avg = (v: number[]) => Math.round(v.slice(a, b).reduce((x, y) => x + y, 0) / per);
  return { demandTokPerSec: avg(s.demandTokPerSec), tokPerSec: avg(s.tokPerSec), p95MsMax: Math.max(...s.p95Ms.slice(a, b)), kvCacheMax: Math.max(...s.kvCacheUsage.slice(a, b)), queueMax: Math.max(...s.queueDepth.slice(a, b)), sloP95Ms: SERVICE[svc].sloP95Ms };
}

export const windowHours = (w: number) => [w * WINDOW_H, (w + 1) * WINDOW_H] as const;
export const changesNear = (node: string, from: number, to: number) => CHANGES.filter((c) => c.node === node && c.at >= from && c.at < to);
