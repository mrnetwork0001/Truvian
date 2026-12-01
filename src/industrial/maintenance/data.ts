/**
 * NVIDIA #26 data layer: the AI4I 2020 Predictive Maintenance Dataset (UCI,
 * CC BY 4.0, industrial/maintenance/data/LICENSE.md), 10,000 machining runs in
 * time order with air and process temperature, spindle speed, torque, tool
 * wear and labelled failures by mode.
 *
 * Read here as one milling line's history:
 *  - telemetry: each row is one run (UDI = sequence number);
 *  - maintenance records: tool wear counts minutes since the last tool change,
 *    so every drop in tool wear is a tool-change event, and the log of past
 *    tool lives is derived from those (119 changes in the file);
 *  - incidents: Machine failure = 1, with the mode flags TWF (tool wear), HDF
 *    (heat dissipation), PWF (power), OSF (overstrain), RNF (random).
 *    Known quirks kept as they are: 9 failures carry no mode flag, and 18 of
 *    19 RNF flags have Machine failure = 0 (they are not counted as failures).
 *
 * The split is deterministic: runs with UDI divisible by 5 are held out
 * (2,000 runs) and never used to fit or tune anything.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const DATA_PATH = resolve('industrial/maintenance/data/ai4i2020.csv');
export const DATA_SHA256 = 'dc6630cd9b1f0f853922fad78a1b6436570d3f1ec863f1dd5c4340ac56bc8a8e';
export const MODES = ['TWF', 'HDF', 'PWF', 'OSF', 'RNF'] as const;
export type Mode = (typeof MODES)[number];

export interface Run {
  udi: number;
  productId: string;
  type: 'L' | 'M' | 'H';
  airK: number;
  processK: number;
  rpm: number;
  torqueNm: number;
  wearMin: number;
  failure: boolean;
  modes: Mode[];
}

/** Derived engineering quantities an investigator would compute. */
export interface Derived {
  deltaK: number;
  powerW: number;
  /** tool wear x torque, minNm */
  strain: number;
}

export function derive(r: Run): Derived {
  return {
    deltaK: Math.round((r.processK - r.airK) * 10) / 10,
    powerW: Math.round(r.torqueNm * r.rpm * 2 * Math.PI / 60),
    strain: Math.round(r.wearMin * r.torqueNm),
  };
}

export function parseCsv(text: string): Run[] {
  const lines = text.replace(/^﻿/, '').trim().split(/\r?\n/);
  const head = lines[0]!.split(',');
  const col = (n: string) => { const i = head.indexOf(n); if (i < 0) throw new Error(`column ${n} missing`); return i; };
  const c = {
    udi: col('UDI'), pid: col('Product ID'), type: col('Type'), air: col('Air temperature [K]'), proc: col('Process temperature [K]'),
    rpm: col('Rotational speed [rpm]'), tq: col('Torque [Nm]'), wear: col('Tool wear [min]'), mf: col('Machine failure'),
  };
  const modeCol = MODES.map((m) => col(m));
  return lines.slice(1).map((l) => {
    const f = l.split(',');
    const type = f[c.type] as Run['type'];
    if (!['L', 'M', 'H'].includes(type)) throw new Error(`bad type ${type}`);
    return {
      udi: Number(f[c.udi]), productId: f[c.pid]!, type,
      airK: Number(f[c.air]), processK: Number(f[c.proc]), rpm: Number(f[c.rpm]), torqueNm: Number(f[c.tq]), wearMin: Number(f[c.wear]),
      failure: f[c.mf] === '1',
      // A mode flag without Machine failure is not a failure (the RNF quirk)
      modes: f[c.mf] === '1' ? MODES.filter((_, i) => f[modeCol[i]!] === '1') : [],
    };
  });
}

export function loadRuns(path = DATA_PATH): Run[] {
  return parseCsv(readFileSync(path, 'utf8'));
}

export const isTest = (r: Run): boolean => r.udi % 5 === 0;

/** Tool-change events: indices where tool wear drops. */
export function toolChanges(runs: Run[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < runs.length; i++) if (runs[i]!.wearMin < runs[i - 1]!.wearMin) out.push(i);
  return out;
}

/**
 * The maintenance record as of run i: minutes on the current tool, runs on it,
 * and the lives (final wear) of the last three tools, from the change log.
 */
export function maintenanceRecord(runs: Run[], i: number, changes = toolChanges(runs)) {
  const past = changes.filter((c) => c <= i);
  const start = past.length ? past[past.length - 1]! : 0;
  const lives = past.slice(-3).map((c) => runs[c - 1]!.wearMin);
  return {
    toolMinutes: runs[i]!.wearMin,
    runsOnTool: i - start + 1,
    previousToolLivesMin: lives,
    toolChangesSoFar: past.length,
  };
}
