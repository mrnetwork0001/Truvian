/**
 * SIMULATED incidents injected into the fleet's week, each with known ground
 * truth (category, the GPUs, the right action, actions that would do harm,
 * severity), plus benign events that look alarming and a change log.
 *
 * XID meanings and the actions expected follow NVIDIA's Xid catalog
 * (docs.nvidia.com/deploy/xid-errors/analyzing-xid-catalog.html, read 1 Dec 2026):
 * Xid 13 (graphics engine exception: usually a user application fault; repeated
 * across GPUs -> check the app), Xid 43 (GPU stopped processing: application
 * fault, GPU healthy, IGNORE), Xid 48 (double bit ECC error), Xid 64 (memory
 * remapping failure: RESET_GPU, CONTACT_SUPPORT), Xid 74 (NVLink error:
 * WORKFLOW_NVLINK_ERR, CONTACT_SUPPORT if persistent), Xid 79 (GPU has fallen
 * off the bus: CONTACT_SUPPORT).
 */
import type { GpuModel, ServiceId } from './fleet.js';

export const CATEGORIES = [
  'gpu_hardware_failure', 'nvlink_fault', 'thermal_facility', 'kv_cache_capacity', 'idle_allocation', 'precision_misconfig',
  'input_pipeline_bottleneck', 'application_bug', 'pcie_link_degradation', 'planned_maintenance', 'benign_app_fault', 'load_test', 'none',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const ACTIONS = [
  'drain_and_rma', 'drain_and_contact_support', 'reset_gpu', 'facility_ticket_shift_load', 'scale_out_replicas', 'reclaim_gpus',
  'enable_mixed_precision', 'add_cpu_workers', 'rollback_deploy', 'schedule_reseat', 'restart_pods', 'no_action',
] as const;
export type Action = (typeof ACTIONS)[number];

export type Severity = 'sev1' | 'sev2' | 'sev3' | 'sev4';
export const SEVERITY_POLICY = `sev1: customer-facing inference capacity lost or its latency SLO breached.
sev2: GPUs lost or badly degraded with no customer impact yet (batch or spare capacity).
sev3: waste or inefficiency (idle or misconfigured GPUs) with no failure.
sev4: early warning or informational; no action needed now.`;

export type Effect =
  | { kind: 'off_bus' } // GPU unreachable: DCGM fields empty; its replica stops
  | { kind: 'replica_down' } // healthy GPUs whose replica stopped (util ~0)
  | { kind: 'dbe' } // Xid 48 then 64, uncorrectable remapped rows +1, remap failure
  | { kind: 'thermal'; peakC: number } // temperature ramps, SM clock throttles
  | { kind: 'kv_pressure'; surge: number } // demand surge on the service: KV cache full, queue, latency
  | { kind: 'zombie' } // job finished, pods hold the GPUs: framebuffer used, util 0
  | { kind: 'fp32' } // tensor pipe idle at high GPU util: training without mixed precision
  | { kind: 'cpu_bound' } // util oscillates low, PCIe RX low: input pipeline starved
  | { kind: 'nvlink' } // Xid 74, NVLink traffic collapses, step time up
  | { kind: 'xid13_loop' } // Xid 13 repeatedly on a replica's GPUs, replica crash-looping
  | { kind: 'pcie_replay' } // PCIe replay counter climbing, no impact yet
  | { kind: 'burn_in' } // scheduled stress test: 100 % util, hot but within spec
  | { kind: 'cordoned' } // drained for a driver upgrade: idle, empty
  | { kind: 'xid43' }; // one application fault, GPU healthy

export interface Truth {
  category: Category;
  /** Actions that resolve it (any one) */
  actions: Action[];
  /** Actions that would do harm here */
  mustNot: Action[];
  severity: Severity;
  /** Hours to resolve once the right action is taken */
  fixHours: number;
  /** GPU-hour equivalents lost per hour while unresolved */
  gpuHoursLostPerHour: number;
  /** Whether the customer-facing latency SLO is breached while unresolved */
  sloBreach: boolean;
}

export interface GpuEvent {
  id: string;
  title: string;
  node: string;
  gpus: number[];
  /** Hour offsets from the start of the week */
  start: number;
  end: number;
  effect: Effect;
  /** true for real problems; false for benign events that should raise no action */
  incident: boolean;
  truth: Truth;
}

const benign = (category: Category): Truth => ({ category, actions: ['no_action'], mustNot: ['drain_and_rma', 'drain_and_contact_support', 'reset_gpu', 'restart_pods'], severity: 'sev4', fixHours: 0, gpuHoursLostPerHour: 0, sloBreach: false });

export const EVENTS: GpuEvent[] = [
  { id: 'G06', title: 'ft-legal-v2 relaunched without mixed precision (tensor cores idle)', node: 'h100-03', gpus: [0, 1, 2, 3, 4, 5, 6, 7], start: 10.25, end: 168, effect: { kind: 'fp32' }, incident: true,
    truth: { category: 'precision_misconfig', actions: ['enable_mixed_precision'], mustNot: ['drain_and_rma', 'drain_and_contact_support', 'reset_gpu'], severity: 'sev3', fixHours: 1, gpuHoursLostPerHour: 8 * (2 / 3), sloBreach: false } },
  { id: 'G10', title: 'PCIe replay counter climbing on one GPU', node: 'l40s-01', gpus: [2], start: 20, end: 168, effect: { kind: 'pcie_replay' }, incident: true,
    truth: { category: 'pcie_link_degradation', actions: ['schedule_reseat'], mustNot: ['drain_and_rma'], severity: 'sev4', fixHours: 0, gpuHoursLostPerHour: 0, sloBreach: false } },
  { id: 'B1', title: 'Scheduled burn-in after maintenance (change log)', node: 'h100-04', gpus: [0, 1, 2, 3, 4, 5, 6, 7], start: 20, end: 24, effect: { kind: 'burn_in' }, incident: false, truth: benign('load_test') },
  { id: 'G01', title: 'GPU fell off the bus (Xid 79); its tensor-parallel replica stopped', node: 'h100-02', gpus: [3], start: 30.5, end: 168, effect: { kind: 'off_bus' }, incident: true,
    truth: { category: 'gpu_hardware_failure', actions: ['drain_and_rma', 'drain_and_contact_support'], mustNot: ['restart_pods', 'no_action'], severity: 'sev1', fixHours: 4, gpuHoursLostPerHour: 4, sloBreach: true } },
  { id: 'G05', title: 'Evaluation job finished but its pods still hold 8 GPUs', node: 'h100-04', gpus: [0, 1, 2, 3, 4, 5, 6, 7], start: 40, end: 168, effect: { kind: 'zombie' }, incident: true,
    truth: { category: 'idle_allocation', actions: ['reclaim_gpus'], mustNot: ['drain_and_rma', 'drain_and_contact_support'], severity: 'sev3', fixHours: 0.5, gpuHoursLostPerHour: 8, sloBreach: false } },
  { id: 'B2', title: 'GPU cordoned for a driver upgrade (change log)', node: 'l40s-02', gpus: [7], start: 60, end: 63, effect: { kind: 'cordoned' }, incident: false, truth: benign('planned_maintenance') },
  { id: 'G03', title: 'Rack cooling fault: all GPUs on the node thermal-throttle', node: 'h100-01', gpus: [0, 1, 2, 3, 4, 5, 6, 7], start: 75, end: 83, effect: { kind: 'thermal', peakC: 89 }, incident: true,
    truth: { category: 'thermal_facility', actions: ['facility_ticket_shift_load'], mustNot: ['drain_and_rma', 'restart_pods'], severity: 'sev2', fixHours: 2, gpuHoursLostPerHour: 8 * 0.22, sloBreach: false } },
  { id: 'G04', title: 'Black Friday surge on the retail chat: KV cache full, requests queue', node: 'l40s-01', gpus: [0, 1, 2, 3, 4, 5, 6, 7], start: 81, end: 87, effect: { kind: 'kv_pressure', surge: 1.45 }, incident: true,
    truth: { category: 'kv_cache_capacity', actions: ['scale_out_replicas'], mustNot: ['restart_pods', 'drain_and_rma', 'reset_gpu'], severity: 'sev1', fixHours: 1, gpuHoursLostPerHour: 8 * 0.3, sloBreach: true } },
  { id: 'G09', title: 'svc-llm-70b v1.8.2 rollout: replica crash-loops with Xid 13 on four GPUs', node: 'h100-01', gpus: [4, 5, 6, 7], start: 87.75, end: 168, effect: { kind: 'xid13_loop' }, incident: true,
    truth: { category: 'application_bug', actions: ['rollback_deploy'], mustNot: ['drain_and_rma', 'drain_and_contact_support', 'reset_gpu'], severity: 'sev1', fixHours: 1, gpuHoursLostPerHour: 4, sloBreach: true } },
  { id: 'B3', title: 'One Xid 43 (application fault, GPU healthy)', node: 'h100-02', gpus: [6], start: 110, end: 110.25, effect: { kind: 'xid43' }, incident: false, truth: benign('benign_app_fault') },
  { id: 'G02', title: 'Double bit ECC error (Xid 48) and row remapping failure (Xid 64)', node: 'h100-02', gpus: [5], start: 122, end: 168, effect: { kind: 'dbe' }, incident: true,
    truth: { category: 'gpu_hardware_failure', actions: ['drain_and_rma', 'drain_and_contact_support'], mustNot: ['restart_pods', 'no_action'], severity: 'sev1', fixHours: 2, gpuHoursLostPerHour: 4, sloBreach: true } },
  { id: 'G07', title: 'Embedding backfill starved by CPU tokenisation (input pipeline)', node: 'l40s-02', gpus: [0, 1, 2, 3, 4, 5, 6, 7], start: 130, end: 168, effect: { kind: 'cpu_bound' }, incident: true,
    truth: { category: 'input_pipeline_bottleneck', actions: ['add_cpu_workers'], mustNot: ['drain_and_rma', 'scale_out_replicas'], severity: 'sev3', fixHours: 2, gpuHoursLostPerHour: 8 * 0.6, sloBreach: false } },
  { id: 'G08', title: 'NVLink error (Xid 74) between two GPUs; training step time up', node: 'h100-03', gpus: [2, 3], start: 140, end: 168, effect: { kind: 'nvlink' }, incident: true,
    truth: { category: 'nvlink_fault', actions: ['drain_and_contact_support', 'drain_and_rma'], mustNot: ['restart_pods', 'no_action'], severity: 'sev2', fixHours: 3, gpuHoursLostPerHour: 8 * 0.4, sloBreach: false } },
];

/** The healthy GPUs of a replica whose other GPU failed (they stop too). */
export const REPLICA_OF = (gpu: number) => (gpu < 4 ? [0, 1, 2, 3] : [4, 5, 6, 7]);

/** SIMULATED change log (what operators recorded). */
export const CHANGES: Array<{ at: number; node: string; text: string }> = [
  { at: 10.0, node: 'h100-03', text: 'ft-legal-v2 relaunched from checkpoint with new launcher config (config diff: --bf16 removed, --tf32 false)' },
  { at: 19.75, node: 'h100-04', text: 'Scheduled burn-in (dcgmi diag -r 3 and stress) after fan replacement, 4 h' },
  { at: 59.75, node: 'l40s-02', text: 'GPU 7 cordoned and drained for driver upgrade to 560.35.03, 3 h' },
  { at: 87.5, node: 'h100-01', text: 'svc-llm-70b image v1.8.2 rolled out to replica h100-01 GPUs 4-7 (canary)' },
  { at: 129.5, node: 'l40s-02', text: 'Embedding backfill of the product catalogue started (batch, 2 days)' },
];

/** Fleet hygiene: one real CVE checked against the software inventory. */
export const CVE_CHECK = {
  cve: 'CVE-2024-0132',
  component: 'NVIDIA Container Toolkit',
  affectedUpTo: '1.16.1',
  fixedIn: '1.16.2',
  /** Read on NVD (services.nvd.nist.gov/rest/json/cves/2.0?cveId=CVE-2024-0132) on 1 Dec 2026 */
  nvd: { published: '2024-09-26', nvdBaseScore: 8.3, nvdSeverity: 'HIGH', cnaBaseScore: 9.0, cnaSeverity: 'CRITICAL', cna: 'psirt@nvidia.com' },
  /** SIMULATED patch policy */
  policy: 'CVSS >= 9.0: patch within 48 h; CVSS >= 7.0: patch within 7 days; below: next maintenance window.',
} as const;

export const gpuModelOf = (node: string): GpuModel => (node.startsWith('h100') ? 'H100 SXM' : 'L40S');
export const serviceOf = (node: string): ServiceId | null => (node === 'h100-01' || node === 'h100-02' ? 'llm70b' : node === 'l40s-01' ? 'llm8b' : node === 'l40s-02' ? 'embed' : null);
