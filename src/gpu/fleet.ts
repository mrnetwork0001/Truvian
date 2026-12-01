/**
 * NVIDIA use case #24, GPU infrastructure and inference economics: the
 * SIMULATED fleet. Nothing here is a real data centre. A GPU hall of six
 * 8-GPU servers (32 H100 SXM, 16 L40S), placed in California's NP15 price
 * zone so that its hourly power decisions can use real CAISO prices.
 *
 * Real inputs (cited, with dates, in gpu/README.md): the GPU rental prices
 * used to value a lost GPU-hour, and the GPUs' maximum power from NVIDIA's
 * product pages. Everything else (workloads, load, the cost model) is
 * simulated and labelled so.
 */

export const GPU_LABEL = 'SIMULATED: invented GPU fleet, workloads and telemetry in NVIDIA DCGM field names; not a real data centre';

/** The observed week: 24 Nov 2026 00:00 PST to 1 Dec 2026 00:00 PST (the CAISO operating days 24-30 Nov). */
export const T0 = Date.parse('2026-11-24T08:00:00Z') / 1000;
export const HOURS = 168;
export const SAMPLE_S = 900; // 15-minute samples (dcgm-exporter scrapes every 30 s by default; aggregated here)
export const SAMPLES = (HOURS * 3600) / SAMPLE_S;
export const WINDOW_H = 6; // detection windows per node
export const WINDOWS = HOURS / WINDOW_H;

export const iso = (t: number) => new Date(t * 1000).toISOString().replace('.000Z', 'Z');
/** Pacific (PST, UTC-8, no daylight time in this week) hour of day at hour offset h. */
export const pacificHour = (h: number) => ((Math.floor(h) % 24) + 24) % 24;
/** Pacific operating day 0..6 at hour offset h. */
export const dayOf = (h: number) => Math.floor(h / 24);

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function seedOf(...parts: Array<string | number>): number {
  let h = 0x811c9dc5;
  for (const ch of parts.join('|')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h;
}

export type GpuModel = 'H100 SXM' | 'L40S';
export type Workload = 'llm70b' | 'finetune' | 'flex' | 'llm8b' | 'embed';

export interface Node {
  name: string;
  model: GpuModel;
  workload: Workload;
  /** What runs there, in words */
  role: string;
  /** Software inventory (SIMULATED) */
  driver: string;
  containerToolkit: string;
}

export const NODES: Node[] = [
  { name: 'h100-01', model: 'H100 SXM', workload: 'llm70b', role: 'svc-llm-70b: Llama 3.1 70B Instruct FP8, 2 replicas x tensor parallel 4 (GPUs 0-3, 4-7)', driver: '560.35.03', containerToolkit: '1.17.3' },
  { name: 'h100-02', model: 'H100 SXM', workload: 'llm70b', role: 'svc-llm-70b: Llama 3.1 70B Instruct FP8, 2 replicas x tensor parallel 4 (GPUs 0-3, 4-7)', driver: '560.35.03', containerToolkit: '1.17.3' },
  { name: 'h100-03', model: 'H100 SXM', workload: 'finetune', role: 'batch: ft-legal-v2 fine-tune, 8 GPUs, data parallel over NVLink (deferrable, deadline 1 Dec)', driver: '550.90.07', containerToolkit: '1.16.1' },
  { name: 'h100-04', model: 'H100 SXM', workload: 'flex', role: 'flex pool: nightly batch evaluation jobs, inference overflow', driver: '550.90.07', containerToolkit: '1.16.1' },
  { name: 'l40s-01', model: 'L40S', workload: 'llm8b', role: 'svc-llm-8b: Llama 3.1 8B Instruct (retail chat assistant), 8 replicas x 1 GPU', driver: '560.35.03', containerToolkit: '1.17.3' },
  { name: 'l40s-02', model: 'L40S', workload: 'embed', role: 'svc-embed: embedding service, 8 replicas x 1 GPU', driver: '560.35.03', containerToolkit: '1.17.3' },
];

export const GPUS_PER_NODE = 8;
/** Framebuffer, MiB (nominal 80 GiB and 48 GiB) */
export const FB_MIB: Record<GpuModel, number> = { 'H100 SXM': 81920, L40S: 49152 };

/**
 * REAL: NVIDIA's product pages, read 1 Dec 2026: H100 SXM "Max Thermal Design
 * Power (TDP) Up to 700W (configurable)"; L40S "Max power consumption 350 W".
 */
export const MAX_POWER_W: Record<GpuModel, number> = { 'H100 SXM': 700, L40S: 350 };
export const POWER_SOURCES = [
  { model: 'H100 SXM', fact: 'Max TDP up to 700 W (configurable); 80 GB; 3.35 TB/s', url: 'https://www.nvidia.com/en-us/data-center/h100/', read: '2026-12-01' },
  { model: 'L40S', fact: 'Max power consumption 350 W; 48 GB GDDR6 with ECC', url: 'https://www.nvidia.com/en-us/data-center/l40s/', read: '2026-12-01' },
] as const;

/**
 * REAL: on-demand GPU rental prices used to value one GPU-hour, read 1 Dec 2026.
 * RunPod's pricing page (marked "Updated November 26, 2026"): H100 SXM 4.39 USD/h
 * and L40S 1.09 USD/h on Secure Cloud, H100 SXM 2.69 USD/h on Community Cloud.
 * Lambda's pricing page: NVIDIA HGX H100 (8x) 4.59 USD per GPU-hour.
 */
export const GPU_HOUR_USD: Record<GpuModel, number> = { 'H100 SXM': 4.39, L40S: 1.09 };
/** What deferrable batch GPU-hours are worth: the cheapest H100 rental cited (RunPod Community Cloud). */
export const BATCH_VALUE_USD_PER_H100_HOUR = 2.69;
export const PRICE_SOURCES = [
  { item: 'H100 SXM, Secure Cloud, on demand', usdPerGpuHour: 4.39, url: 'https://www.runpod.io/pricing', read: '2026-12-01', pageDate: 'Updated November 26, 2026' },
  { item: 'L40S, Secure Cloud, on demand', usdPerGpuHour: 1.09, url: 'https://www.runpod.io/pricing', read: '2026-12-01', pageDate: 'Updated November 26, 2026' },
  { item: 'H100 SXM, Community Cloud, on demand', usdPerGpuHour: 2.69, url: 'https://www.runpod.io/pricing', read: '2026-12-01', pageDate: 'Updated November 26, 2026' },
  { item: 'NVIDIA HGX H100 (8x), on demand', usdPerGpuHour: 4.59, url: 'https://lambda.com/pricing', read: '2026-12-01', pageDate: 'none on the page' },
] as const;

/** SIMULATED operating costs. */
export const SIM_COSTS = {
  /** One engineer-hour spent on an alert */
  engineerHourUsd: 150,
  /** Customer-facing latency SLO breach, per hour */
  sloBreachUsdPerHour: 200,
  /** Hours a wrongly drained node stays out of service */
  wrongDrainHours: 4,
  /** A missed or misdiagnosed problem is found at the next daily operations review */
  reviewHours: 24,
  /** Server overhead (CPU, memory, fans, NICs) on top of GPU board power */
  serverOverhead: 0.35,
  /** Facility power usage effectiveness */
  pue: 1.3,
} as const;

/** SIMULATED serving capacity per replica at full load. */
export const SERVICE = {
  llm70b: { title: 'svc-llm-70b', replicas: 4, gpusPerReplica: 4, tokPerSecPerReplica: 2400, sloP95Ms: 2500, baseP95Ms: 900 },
  llm8b: { title: 'svc-llm-8b', replicas: 8, gpusPerReplica: 1, tokPerSecPerReplica: 1800, sloP95Ms: 1200, baseP95Ms: 350 },
  embed: { title: 'svc-embed', replicas: 8, gpusPerReplica: 1, tokPerSecPerReplica: 40000, sloP95Ms: 400, baseP95Ms: 60 },
} as const;
export type ServiceId = keyof typeof SERVICE;

/** Inference load, 0..1 of design demand, by Pacific hour; Thanksgiving (day 2) quieter, Black Friday (day 3) busier for the retail chat. */
export function loadAt(h: number, svc: ServiceId): number {
  const ph = pacificHour(h);
  const shape = [0.22, 0.2, 0.18, 0.18, 0.2, 0.25, 0.35, 0.5, 0.65, 0.78, 0.86, 0.92, 0.95, 0.93, 0.9, 0.88, 0.9, 0.95, 0.97, 0.93, 0.82, 0.65, 0.45, 0.3][ph]!;
  const d = dayOf(h);
  let f = 1;
  if (d === 2) f = 0.75; // Thanksgiving, 26 Nov 2026
  if (d === 3 && svc === 'llm8b') f = 1.15; // Black Friday, 27 Nov 2026
  if (d === 4 || d === 5) f = 0.85; // weekend (day 0 is Tuesday 24 Nov)
  return Math.min(1.2, shape * f);
}
