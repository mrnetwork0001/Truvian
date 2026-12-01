/**
 * NVIDIA #27 inspection: two NVIDIA vision models read each tile pair
 * (golden template, board under test) against the inspection spec, and
 * policies combine them into pass / reject / hold-for-review.
 *
 * Policies, all from the same two readings per tile:
 *  - nano alone: Nemotron 3 Nano Omni 30B (3B active);
 *  - super alone: Nemotron 3.5 Super VL 120B (12B active);
 *  - tiered: Nano passes a tile it calls clean with confidence >= 0.9;
 *    everything else is decided by Super;
 *  - consensus with escalation: both agree -> that verdict; they disagree ->
 *    uncertain, held for review and escalated (the board image's integrity is
 *    bought from Telegraph; a human re-inspects the tile).
 */
import { firstJson } from '../../shield/commerce/llm.js';
import { TYPE_NAMES, type Tile } from './dataset.js';

export const INSPECTION_SPEC = `Inspection spec (bare PCB, automated optical inspection against a golden template): reject the tile if the board under test differs from the template by any open (broken trace), short (unwanted copper bridge between conductors), mousebite (bite-shaped notch in a trace edge), spur (thin copper protrusion), spurious copper (copper island that should not be there) or pin-hole (small hole in copper). Ignore uniform shifts of less than 2 pixels and JPEG noise.`;

export const INSPECT_PROMPT = `Image 1: defect-free golden template tile of a printed circuit board (binarised, black = copper, white = bare board). Image 2: the same tile of the board under test.
${INSPECTION_SPEC}
Answer JSON only: {"verdict":"defect"|"clean","types":[zero or more of "open","short","mousebite","spur","copper","pin-hole"],"confidence":<0-1>,"where":"<short description>"}`;

export interface Reading { verdict: 'defect' | 'clean'; types: string[]; confidence: number; where: string }

export function parseReading(text: string): Reading {
  const j = firstJson(text) as Record<string, unknown>;
  const v = String(j.verdict ?? '').toLowerCase();
  if (v !== 'defect' && v !== 'clean') throw new Error(`bad verdict ${String(j.verdict)}`);
  const types = Array.isArray(j.types) ? j.types.map((t) => String(t).toLowerCase().replace(/^spurious copper$/, 'copper').replace(/^pinhole$/, 'pin-hole')).filter((t) => TYPE_NAMES.includes(t)) : [];
  const c = Number(j.confidence);
  return { verdict: v, types: [...new Set(types)].sort(), confidence: Number.isFinite(c) ? Math.max(0, Math.min(1, c)) : 0.5, where: String(j.where ?? '').slice(0, 200) };
}

export type Decision = 'reject' | 'pass' | 'hold';
export interface TileReadings { tile: Tile; nano: Reading | null; super: Reading | null }

/** A failed reading is treated as "hold" (fail safe: never pass a tile nobody read). */
export const POLICIES: Record<string, (t: TileReadings) => { decision: Decision; types: string[] }> = {
  'nano alone': (t) => (t.nano ? { decision: t.nano.verdict === 'defect' ? 'reject' : 'pass', types: t.nano.types } : { decision: 'hold', types: [] }),
  'super alone': (t) => (t.super ? { decision: t.super.verdict === 'defect' ? 'reject' : 'pass', types: t.super.types } : { decision: 'hold', types: [] }),
  'tiered (nano screens, super decides)': (t) => {
    if (t.nano && t.nano.verdict === 'clean' && t.nano.confidence >= 0.9) return { decision: 'pass', types: [] };
    return t.super ? { decision: t.super.verdict === 'defect' ? 'reject' : 'pass', types: t.super.types } : { decision: 'hold', types: [] };
  },
  'consensus, disagreement escalated': (t) => {
    if (!t.nano || !t.super) return { decision: 'hold', types: [] };
    if (t.nano.verdict !== t.super.verdict) return { decision: 'hold', types: [] };
    return { decision: t.super.verdict === 'defect' ? 'reject' : 'pass', types: t.super.types };
  },
};

export function scorePolicy(items: TileReadings[], policy: (t: TileReadings) => { decision: Decision; types: string[] }) {
  let missed = 0, falsePos = 0, caught = 0, cleanPassed = 0, held = 0, heldDefect = 0, typeHit = 0;
  const scored = items.filter((t) => t.tile.label !== 'boundary');
  for (const t of scored) {
    const d = policy(t);
    if (d.decision === 'hold') { held++; if (t.tile.label === 'defect') heldDefect++; continue; }
    if (t.tile.label === 'defect') {
      if (d.decision === 'reject') { caught++; if (d.types.some((x) => t.tile.types.includes(x))) typeHit++; } else missed++;
    } else if (d.decision === 'reject') falsePos++; else cleanPassed++;
  }
  const defects = scored.filter((t) => t.tile.label === 'defect').length;
  const clean = scored.length - defects;
  const r = (x: number) => Math.round(x * 1000) / 1000;
  return {
    tiles: scored.length, defective: defects, clean,
    caught, missed, falsePositives: falsePos, cleanPassed, held, heldDefective: heldDefect,
    missRate: r(missed / Math.max(1, defects)), falsePositiveRate: r(falsePos / Math.max(1, clean)), holdRate: r(held / Math.max(1, scored.length)),
    /** Among caught defective tiles, the share where at least one named type matches a labelled type */
    typeMatch: r(typeHit / Math.max(1, caught)),
  };
}
