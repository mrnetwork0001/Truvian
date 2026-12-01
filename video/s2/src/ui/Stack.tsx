import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { clamp, expo } from "./motion";

/**
 * The film's motif, taken from Truvian's mark: three plates in a stack. The bottom plate is
 * the chain, the gold middle plate is Telegraph's evidence, the top plate is the signed
 * decision. Plates fly in, separate to be named, and lock together.
 */
export type PlateKind = "silver" | "gold" | "ghost";

const FILL: Record<PlateKind, { top: [string, string]; left: string; right: string; edge: string }> = {
  silver: { top: ["#f4f2ee", "#b9b4ab"], left: "#a29d94", right: "#8a857c", edge: "rgba(255,255,255,0.7)" },
  gold: { top: ["#f1d483", "#b48a2c"], left: "#9c7524", right: "#7f5d18", edge: "rgba(255,240,200,0.8)" },
  ghost: { top: ["rgba(236,229,214,0.10)", "rgba(236,229,214,0.03)"], left: "rgba(236,229,214,0.06)", right: "rgba(236,229,214,0.04)", edge: "rgba(236,229,214,0.35)" },
};

/** One isometric slab centred at (x, y) with half-width w, thickness t. */
export const Plate: React.FC<{ x: number; y: number; w: number; t?: number; kind: PlateKind; p?: number; glow?: number; id: string; frame?: boolean }> = ({ x, y, w, t = w * 0.11, kind, p = 1, glow = 0, id, frame }) => {
  const h = w * 0.5; // isometric height of the top face (half-diagonal)
  const f = FILL[kind];
  const top = `M ${x} ${y - h} L ${x + w} ${y} L ${x} ${y + h} L ${x - w} ${y} Z`;
  const left = `M ${x - w} ${y} L ${x} ${y + h} L ${x} ${y + h + t} L ${x - w} ${y + t} Z`;
  const right = `M ${x + w} ${y} L ${x} ${y + h} L ${x} ${y + h + t} L ${x + w} ${y + t} Z`;
  const inner = frame ? `M ${x} ${y - h * 0.62} L ${x + w * 0.62} ${y} L ${x} ${y + h * 0.62} L ${x - w * 0.62} ${y} Z` : null;
  return (
    <g opacity={Math.min(1, p * 1.3)}>
      <defs>
        <linearGradient id={`pt${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={f.top[0]} />
          <stop offset="100%" stopColor={f.top[1]} />
        </linearGradient>
        <filter id={`pg${id}`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation={w * 0.12} /></filter>
      </defs>
      {glow > 0 ? <path d={top} fill={kind === "gold" ? "#e3c46f" : "#ffffff"} opacity={0.55 * glow} filter={`url(#pg${id})`} /> : null}
      <path d={left} fill={f.left} />
      <path d={right} fill={f.right} />
      <path d={top} fill={`url(#pt${id})`} stroke={f.edge} strokeWidth={1.2} />
      {inner ? <path d={inner} fill="none" stroke="rgba(0,0,0,0.18)" strokeWidth={1.2} /> : null}
    </g>
  );
};

/**
 * The stack: three plates at (x, y). `gap` is the spacing between plates (0 = locked like the
 * mark), `p` brings them in one after another from below, `glow` lights the gold plate.
 */
export const Stack: React.FC<{
  x: number; y: number; w: number; gap: number; at?: number; every?: number; glow?: number; light?: boolean;
  labels?: [string, string, string]; labelP?: [number, number, number]; labelColor?: string; labelFont?: string; size?: number;
  kinds?: [PlateKind, PlateKind, PlateKind];
}> = ({ x, y, w, gap, at = 0, every = 6, glow = 0, labels, labelP = [1, 1, 1], labelColor = "#ece5d6", labelFont, size = 1920, kinds = ["silver", "gold", "silver"] }) => {
  const f = useCurrentFrame();
  const t = w * 0.11;
  // index 0 = bottom (chain), 1 = middle (evidence), 2 = top (decision)
  return (
    <svg width={size} height={1080} style={{ position: "absolute", left: 0, top: 0, overflow: "visible", pointerEvents: "none" }}>
      {[0, 1, 2].map((i) => {
        const p = interpolate(f, [at + i * every, at + i * every + 22], [0, 1], { ...clamp, easing: expo });
        const py = y - i * (t + gap) + (1 - p) * 160;
        return <Plate key={i} id={`s${x}${i}`} x={x} y={py} w={w} t={t} kind={kinds[i]} p={p} glow={i === 1 ? glow : 0} />;
      })}
      {labels
        ? [0, 1, 2].map((i) => {
            const py = y - i * (t + gap) + t / 2;
            const lp = labelP[i];
            return (
              <g key={`l${i}`} opacity={lp}>
                <line x1={x + w + 18} x2={x + w + 18 + 70 * lp} y1={py} y2={py} stroke={labelColor} strokeOpacity={0.45} strokeWidth={1.5} />
                <text x={x + w + 104} y={py + 12} fill={labelColor} style={{ fontFamily: labelFont, fontSize: 34, letterSpacing: "-0.01em" }}>{labels[i]}</text>
              </g>
            );
          })
        : null}
    </svg>
  );
};
