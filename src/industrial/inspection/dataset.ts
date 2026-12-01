/**
 * NVIDIA #27 data: printed circuit board tiles from DeepPCB
 * (github.com/tangsanli5201/DeepPCB, MIT licence, pinned to commit
 * 08e98c4db5922613fb97176eb3d6497d48260cb1), with the dataset's own defect
 * annotations as the known labels.
 *
 * Each DeepPCB pair is a defect-free template and an aligned tested image,
 * 640 x 640, binarised, with boxes "x1 y1 x2 y2 type" (1 open, 2 short,
 * 3 mousebite, 4 spur, 5 spurious copper, 6 pin-hole). Its README says the
 * authors added artificial defects to every tested image ("we manually
 * argument some artificial defects on each tested image"), so 3 to 12 per
 * image.
 *
 * Every board is cut into a 3 x 3 grid of tiles (213 or 214 px); a tile is the
 * unit inspected. A tile is defective when at least 25% of a box's area lies
 * in it, clean when no box touches it, and "boundary" (not scored) when boxes
 * only graze it.
 */
export const DEEPPCB_COMMIT = '08e98c4db5922613fb97176eb3d6497d48260cb1';
export const RAW_BASE = `https://raw.githubusercontent.com/tangsanli5201/DeepPCB/${DEEPPCB_COMMIT}/PCBData/`;
export const DEFECT_TYPES: Record<number, string> = { 1: 'open', 2: 'short', 3: 'mousebite', 4: 'spur', 5: 'copper', 6: 'pin-hole' };
export const TYPE_NAMES = Object.values(DEFECT_TYPES);
export const GRID = 3;
export const SIZE = 640;
export const MIN_OVERLAP = 0.25;

export interface Box { x1: number; y1: number; x2: number; y2: number; type: string }
export interface Tile { id: string; board: string; row: number; col: number; x: number; y: number; w: number; h: number; label: 'defect' | 'clean' | 'boundary'; types: string[]; boxes: number }

export function parseAnnotation(text: string): Box[] {
  return text.trim().split(/\r?\n/).filter(Boolean).map((l) => {
    const [x1, y1, x2, y2, t] = l.trim().split(/[\s,]+/).map(Number);
    const type = DEFECT_TYPES[t!];
    if (!type || [x1, y1, x2, y2].some((v) => !Number.isFinite(v))) throw new Error(`bad annotation line: ${l}`);
    return { x1: x1!, y1: y1!, x2: x2!, y2: y2!, type };
  });
}

/** Tile edges: 0, 213, 427, 640 (the last tiles are 213 or 214 wide). */
export function edges(size = SIZE, n = GRID): number[] {
  return Array.from({ length: n + 1 }, (_, i) => Math.round((i * size) / n));
}

export function tilesFor(board: string, boxes: Box[]): Tile[] {
  const e = edges();
  const out: Tile[] = [];
  for (let row = 0; row < GRID; row++) for (let col = 0; col < GRID; col++) {
    const x = e[col]!, y = e[row]!, w = e[col + 1]! - x, h = e[row + 1]! - y;
    let full = 0, graze = 0;
    const types = new Set<string>();
    for (const b of boxes) {
      const ix = Math.max(0, Math.min(b.x2, x + w) - Math.max(b.x1, x));
      const iy = Math.max(0, Math.min(b.y2, y + h) - Math.max(b.y1, y));
      const frac = (ix * iy) / Math.max(1, (b.x2 - b.x1) * (b.y2 - b.y1));
      if (frac >= MIN_OVERLAP) { full++; types.add(b.type); } else if (frac > 0) graze++;
    }
    const label = full ? 'defect' : graze ? 'boundary' : 'clean';
    out.push({ id: `${board}_r${row + 1}c${col + 1}`, board, row: row + 1, col: col + 1, x, y, w, h, label, types: [...types].sort(), boxes: full });
  }
  return out;
}
