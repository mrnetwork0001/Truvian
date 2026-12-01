import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame } from "remotion";
import { mono, sans } from "../theme";
import { clamp } from "./motion";

/**
 * v2 design kit. Black and off-white that cut on the word, one short sentence per shot,
 * plain monochrome panels, and gold used only where the decision lands.
 */
export const K = {
  black: "#000000",
  white: "#f2f0eb",
  ink: "#f5f3ee",
  inkDark: "#121211",
  gray: "#8b8880",
  grayDark: "#6b6860",
  panel: "#171716",
  panelLine: "#262624",
  panelLight: "#ffffff",
  panelLightLine: "#e3e0d8",
  gold: "#c9a23a",
  red: "#d1463b",
  green: "#4fa36b",
};
export type Mode = "dark" | "light";
const ON = (m: Mode) => (m === "dark" ? { fg: K.ink, dim: K.gray, panel: K.panel, line: K.panelLine } : { fg: K.inkDark, dim: K.grayDark, panel: K.panelLight, line: K.panelLightLine });

// Easing: a quick ease-out with a soft settle (no linear moves).
const out = (t: number) => 1 - Math.pow(1 - t, 4);
export const ease = (f: number, a: number, d = 18) => interpolate(f, [a, a + d], [0, 1], { ...clamp, easing: out });
export const springAt = (f: number, at: number, damping = 16, stiffness = 140) => spring({ frame: f - at, fps: 30, config: { damping, stiffness, mass: 0.8 } });

/** A shot: shown for local frames [from, to). Hard cut, as in the reference. */
export const Shot: React.FC<{ from: number; to?: number; mode: Mode; children: React.ReactNode }> = ({ from, to, mode, children }) => {
  const f = useCurrentFrame();
  if (f < from || (to != null && f >= to)) return null;
  return <AbsoluteFill style={{ background: mode === "dark" ? K.black : K.white, color: ON(mode).fg, fontFamily: sans, overflow: "hidden" }}>{children}</AbsoluteFill>;
};

/** One sentence. Words arrive grey and fill to ink as they are spoken (`times` = local frame per word). */
export const Line: React.FC<{ text: string; at: number; every?: number; times?: number[]; mode: Mode; size?: number; x?: number | "center"; y: number; width?: number; accent?: Record<string, string>; align?: "left" | "center" }> = ({ text, at, every = 4, times, mode, size = 58, x = "center", y, width = 1500, accent = {}, align }) => {
  const f = useCurrentFrame();
  const c = ON(mode);
  const words = text.split(" ");
  const center = x === "center";
  const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9$%.'-]/g, "").replace(/\.$/, "");
  const acc = Object.fromEntries(Object.entries(accent).map(([k, v]) => [norm(k), v]));
  return (
    <div style={{ position: "absolute", left: center ? (1920 - width) / 2 : x, top: y, width, textAlign: align ?? (center ? "center" : "left"), fontFamily: sans, fontWeight: 400, fontSize: size, letterSpacing: "-0.025em", lineHeight: 1.16 }}>
      {words.map((w, i) => {
        const t = times?.[i] ?? at + i * every;
        const p = ease(f, t - 6, 10);
        const fill = ease(f, t, 8);
        const a = acc[norm(w)];
        return (
          <span key={i} style={{ display: "inline-block", marginRight: "0.26em", opacity: 0.0 + p, transform: `translateY(${(1 - p) * 10}px)`, color: fill < 1 ? mixColor(c.dim, a ?? c.fg, fill) : a ?? c.fg }}>{w}</span>
        );
      })}
    </div>
  );
};
function mixColor(a: string, b: string, t: number) {
  const h = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const [x, y] = [h(a), h(b)];
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`;
}

/** Small mono label. */
export const Meta: React.FC<{ children: React.ReactNode; mode: Mode; style?: React.CSSProperties }> = ({ children, mode, style }) => (
  <span style={{ fontFamily: mono, fontSize: 17, letterSpacing: "0.02em", color: ON(mode).dim, ...style }}>{children}</span>
);

/** A plain panel, like a product window: header, optional progress, rows. */
export const Panel: React.FC<{ mode: Mode; x: number; y: number; w: number; at: number; title: string; icon?: React.ReactNode; meta?: string; progress?: number; children?: React.ReactNode; h?: number }> = ({ mode, x, y, w, at, title, icon, meta, progress, children, h }) => {
  const f = useCurrentFrame();
  const c = ON(mode);
  const p = springAt(f, at, 18, 160);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, minHeight: h, borderRadius: 22, background: c.panel, boxShadow: mode === "dark" ? `0 0 0 1px ${c.line}` : `0 0 0 1px ${c.line}, 0 30px 60px rgba(0,0,0,0.06)`, opacity: Math.min(1, p * 1.5), transform: `translateY(${(1 - p) * 24}px) scale(${0.97 + 0.03 * p})`, padding: "26px 30px 24px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        {icon}
        <div style={{ fontSize: 26, letterSpacing: "-0.01em", color: c.fg, flex: 1 }}>{title}</div>
        {meta ? <Meta mode={mode}>{meta}</Meta> : null}
      </div>
      {progress != null ? (
        <div style={{ marginTop: 18, height: 6, borderRadius: 3, background: mode === "dark" ? "#2a2a28" : "#ebe8e1" }}>
          <div style={{ height: 6, borderRadius: 3, width: `${progress * 100}%`, background: c.fg }} />
        </div>
      ) : null}
      <div style={{ marginTop: 10 }}>{children}</div>
    </div>
  );
};

export type RowState = "ok" | "no" | "wait" | "warn" | "none";
/** A checklist row: state icon, label, value on the right. Appears at `at`, state lands at `done`. */
export const Row: React.FC<{ mode: Mode; at: number; done?: number; state?: RowState; label: React.ReactNode; value?: React.ReactNode; strong?: boolean }> = ({ mode, at, done, state = "ok", label, value, strong }) => {
  const f = useCurrentFrame();
  const c = ON(mode);
  const p = ease(f, at - 4, 12);
  const d = done ?? at + 10;
  const s: RowState = f >= d ? state : "wait";
  const spin = (f * 12) % 360;
  const col = s === "ok" ? c.fg : s === "no" ? K.red : s === "warn" ? K.gold : c.dim;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "13px 0", opacity: p, transform: `translateY(${(1 - p) * 8}px)` }}>
      <div style={{ width: 26, height: 26, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {s === "wait" ? (
          <svg width={24} height={24} viewBox="0 0 24 24" style={{ transform: `rotate(${spin}deg)` }}><circle cx={12} cy={12} r={9} fill="none" stroke={c.dim} strokeWidth={2.2} strokeDasharray="38 60" strokeLinecap="round" /></svg>
        ) : s === "none" ? null : (
          <svg width={26} height={26} viewBox="0 0 26 26" style={{ transform: `scale(${0.6 + 0.4 * ease(f, d, 8)})` }}>
            <circle cx={13} cy={13} r={12} fill={col} />
            {s === "ok" ? <path d="M7.5 13.5l3.6 3.4L18.8 9" stroke={mode === "dark" ? K.black : K.white} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null}
            {s === "no" ? <path d="M8.5 8.5l9 9M17.5 8.5l-9 9" stroke="#fff" strokeWidth={2.4} strokeLinecap="round" /> : null}
            {s === "warn" ? <path d="M13 7.5v7M13 18.2v.3" stroke={K.black} strokeWidth={2.6} strokeLinecap="round" /> : null}
          </svg>
        )}
      </div>
      <div style={{ flex: 1, fontSize: 22, color: strong ? c.fg : mixColor(c.dim, c.fg, 0.75) }}>{label}</div>
      {value != null ? <div style={{ fontFamily: mono, fontSize: 19, color: f >= d ? col : c.dim }}>{value}</div> : null}
    </div>
  );
};

/** Split-flap counter. Each character flips through to its target. */
export const Flap: React.FC<{ value: string; at: number; mode: Mode; size?: number; x: number | "center"; y: number; stagger?: number; spinFrames?: number; gap?: number }> = ({ value, at, mode, size = 96, x, y, stagger = 2, spinFrames = 18, gap }) => {
  const f = useCurrentFrame();
  const chars = value.split("");
  const cw = size * 0.72, chH = size * 1.12, g = gap ?? size * 0.08;
  const width = chars.reduce((n, ch) => n + (/[0-9A-Z]/.test(ch) ? cw + g : size * 0.32 + g), 0);
  const left = x === "center" ? (1920 - width) / 2 : x;
  let cx = 0;
  const tileBg = mode === "dark" ? "#f2f0eb" : "#111110";
  const tileFg = mode === "dark" ? "#111110" : "#f2f0eb";
  return (
    <div style={{ position: "absolute", left, top: y, height: chH, display: "flex", alignItems: "center" }}>
      {chars.map((ch, i) => {
        const isTile = /[0-9A-Z]/.test(ch);
        const t0 = at + i * stagger;
        const settled = f >= t0 + spinFrames;
        const pool = /[0-9]/.test(ch) ? "0123456789" : "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        const shown = f < t0 ? (isTile ? pool[0] : ch) : settled ? ch : isTile ? pool[Math.floor((f - t0) * 1.6 + i * 3) % pool.length] : ch;
        const flip = isTile && f >= t0 && !settled ? ((f - t0) % 3) / 3 : 0;
        const el = isTile ? (
          <div key={i} style={{ position: "relative", width: cw, height: chH, marginRight: g, borderRadius: size * 0.1, background: tileBg, color: tileFg, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: mono, fontWeight: 500, fontSize: size * 0.82, opacity: ease(f, at - 8 + i * stagger, 10), overflow: "hidden" }}>
            <span style={{ transform: `scaleY(${1 - flip * 0.6})` }}>{shown}</span>
            <div style={{ position: "absolute", left: 0, right: 0, top: "50%", height: Math.max(1, size * 0.025), background: mode === "dark" ? "rgba(0,0,0,0.18)" : "rgba(255,255,255,0.14)" }} />
          </div>
        ) : (
          <div key={i} style={{ width: size * 0.32, marginRight: g, textAlign: "center", fontFamily: mono, fontSize: size * 0.8, color: mode === "dark" ? K.ink : K.inkDark, opacity: ease(f, at + i * stagger, 10) }}>{ch}</div>
        );
        cx += isTile ? cw + g : size * 0.32 + g;
        return el;
      })}
    </div>
  );
};

/** A rubber stamp that comes down, presses, and lifts off to leave its ink. */
export const StampPress: React.FC<{ at: number; text: string; color: string; x: number; y: number; size?: number; rot?: number }> = ({ at, text, color, x, y, size = 54, rot = -8 }) => {
  const f = useCurrentFrame();
  const down = interpolate(f, [at - 14, at], [1, 0], { ...clamp, easing: (t) => t * t });
  const lift = interpolate(f, [at + 6, at + 22], [0, 1], { ...clamp, easing: out });
  const ink = f >= at ? 1 : 0;
  const squash = f >= at && f < at + 6 ? 0.94 : 1;
  const w = text.length * size * 0.72 + size * 1.1, h = size * 1.6;
  const off = (down + lift) * -320;
  const show = f >= at - 14 && lift < 1;
  return (
    <div style={{ position: "absolute", left: x - w / 2, top: y - h / 2, width: w, height: h }}>
      <div style={{ position: "absolute", inset: 0, transform: `rotate(${rot}deg)`, opacity: ink * (0.92 - 0.0 * lift), border: `${size * 0.1}px solid ${color}`, borderRadius: size * 0.16, color, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: mono, fontWeight: 600, fontSize: size, letterSpacing: "0.12em", mixBlendMode: "normal" }}>{text}</div>
      {show ? (
        <div style={{ position: "absolute", left: 0, top: off, width: w, height: h, transform: `rotate(${rot}deg) scaleY(${squash})`, transformOrigin: "50% 100%" }}>
          <div style={{ position: "absolute", left: w * 0.38, top: -h * 1.05, width: w * 0.24, height: h * 0.9, borderRadius: 8, background: "linear-gradient(90deg,#d8d6d0,#f4f2ee 45%,#c9c6bf)" }} />
          <div style={{ position: "absolute", left: w * 0.3, top: -h * 1.35, width: w * 0.4, height: h * 0.42, borderRadius: h, background: "linear-gradient(180deg,#fafaf8,#d9d7d1)" }} />
          <div style={{ position: "absolute", left: -6, top: -h * 0.28, width: w + 12, height: h * 0.42, borderRadius: 10, background: "linear-gradient(180deg,#fbfaf7,#dcdad3)", boxShadow: "0 8px 20px rgba(0,0,0,0.35)" }} />
          <div style={{ position: "absolute", inset: 0, borderRadius: size * 0.16, background: color, opacity: 0.85 }} />
        </div>
      ) : null}
    </div>
  );
};

/** The motif as a flat character: Truvian's three plates. `gap` separates them, `lift` raises the top plate. */
export const Plates: React.FC<{ x: number; y: number; w: number; mode: Mode; gap?: number; at?: number; lift?: number; light?: [number, number, number]; tilt?: number }> = ({ x, y, w, mode, gap = 0, at = -100, lift = 0, light = [1, 1, 1], tilt = 0 }) => {
  const f = useCurrentFrame();
  const h = w * 0.5, t = w * 0.13;
  const breathe = Math.sin(f / 22) * w * 0.012;
  const P = mode === "dark"
    ? [{ top: "#f2f0eb", l: "#c9c6bf", r: "#a9a69e" }, { top: "#d9b44b", l: "#b08b2a", r: "#8f6f1e" }, { top: "#f2f0eb", l: "#c9c6bf", r: "#a9a69e" }]
    : [{ top: "#1b1b1a", l: "#2c2c2a", r: "#0e0e0d" }, { top: "#d9b44b", l: "#b08b2a", r: "#8f6f1e" }, { top: "#1b1b1a", l: "#2c2c2a", r: "#0e0e0d" }];
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0, overflow: "visible", pointerEvents: "none" }}>
      <g transform={`rotate(${tilt} ${x} ${y})`}>
        {[0, 1, 2].map((i) => {
          const p = springAt(f, at + i * 4, 15, 130);
          const yy = y - i * (t + gap + breathe) - (i === 2 ? lift : 0) + (1 - p) * 120;
          const ghost = mode === "dark" ? { top: "#2b2b29", l: "#222220", r: "#1a1a18" } : { top: "#dedbd3", l: "#cfccc4", r: "#c2bfb7" };
          const c = light[i] < 0.6 ? ghost : P[i];
          const top = `M ${x} ${yy - h} L ${x + w} ${yy} L ${x} ${yy + h} L ${x - w} ${yy} Z`;
          const left = `M ${x - w} ${yy} L ${x} ${yy + h} L ${x} ${yy + h + t} L ${x - w} ${yy + t} Z`;
          const right = `M ${x + w} ${yy} L ${x} ${yy + h} L ${x} ${yy + h + t} L ${x + w} ${yy + t} Z`;
          return (
            <g key={i} opacity={Math.min(1, p * 1.4)}>
              <path d={left} fill={c.l} />
              <path d={right} fill={c.r} />
              <path d={top} fill={c.top} />
            </g>
          );
        })}
      </g>
    </svg>
  );
};

/** A logo in a neutral rounded tile. */
export const Tile: React.FC<{ src: string; size?: number; mode: Mode; style?: React.CSSProperties; logoH?: number }> = ({ src, size = 84, mode, style, logoH }) => (
  <div style={{ width: size, height: size, borderRadius: size * 0.26, background: mode === "dark" ? "#1a1a19" : "#ffffff", boxShadow: mode === "dark" ? "0 0 0 1px #2a2a28" : "0 0 0 1px #e3e0d8", display: "flex", alignItems: "center", justifyContent: "center", ...style }}>
    <Img src={staticFile(src)} style={{ height: logoH ?? size * 0.46, width: "auto", maxWidth: size * 0.7, objectFit: "contain" }} />
  </div>
);

/** Logo tiles orbiting a centre, appearing one by one. */
export const Ring: React.FC<{ logos: string[]; cx: number; cy: number; r: number; at: number; mode: Mode; size?: number; every?: number; spin?: number }> = ({ logos, cx, cy, r, at, mode, size = 84, every = 3, spin = 0.12 }) => {
  const f = useCurrentFrame();
  return (
    <>
      <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0 }}>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke={mode === "dark" ? "#2a2a28" : "#dcd9d1"} strokeWidth={1.5} strokeDasharray={`${2 * Math.PI * r * ease(f, at - 10, 30)} 9999`} transform={`rotate(-90 ${cx} ${cy})`} />
      </svg>
      {logos.map((l, i) => {
        const a = (i / logos.length) * Math.PI * 2 - Math.PI / 2 + (f * spin * Math.PI) / 180;
        const p = springAt(f, at + i * every, 14, 150);
        return (
          <div key={l} style={{ position: "absolute", left: cx + Math.cos(a) * r - size / 2, top: cy + Math.sin(a) * r - size / 2, opacity: Math.min(1, p * 1.4), transform: `scale(${0.5 + 0.5 * p})` }}>
            <Tile src={l} size={size} mode={mode} />
          </div>
        );
      })}
    </>
  );
};

/** Pill: a short mono tag. */
export const Pill: React.FC<{ mode: Mode; children: React.ReactNode; style?: React.CSSProperties; gold?: boolean }> = ({ mode, children, style, gold }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "8px 16px", borderRadius: 999, fontFamily: mono, fontSize: 18, background: gold ? K.gold : mode === "dark" ? "#1c1c1b" : "#ffffff", color: gold ? K.black : mode === "dark" ? K.ink : K.inkDark, boxShadow: gold ? "none" : mode === "dark" ? "0 0 0 1px #2c2c2a" : "0 0 0 1px #e3e0d8", ...style }}>{children}</span>
);
