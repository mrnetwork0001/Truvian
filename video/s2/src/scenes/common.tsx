import React from "react";
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { scene, wordAt } from "../timing";
import { C, display, mono, sans, serif } from "../theme";
import { clamp, expo, pop } from "../ui/motion";
import onchain from "../../data/onchain.json";

/** Scene-local frame and word cues: rel("word", n) is when the nth "word" is spoken, scene-local. */
export function useCue(id: string) {
  const s = scene(id);
  const f = useCurrentFrame();
  const rel = (w: string, n = 0) => wordAt(id, w, n) - s.from;
  return { s, f, rel, dur: s.durationInFrames };
}

export const Fill: React.FC<{ bg: string; children: React.ReactNode; color?: string }> = ({ bg, children, color = C.bone }) => (
  <AbsoluteFill style={{ background: bg, fontFamily: sans, color, overflow: "hidden" }}>{children}</AbsoluteFill>
);

/** Small mono kicker with a gold square, as on truvian.xyz's section numbers. */
export const Kicker: React.FC<{ children: React.ReactNode; color?: string; dot?: string; size?: number; style?: React.CSSProperties }> = ({ children, color = "rgba(236,229,214,0.6)", dot = C.gold, size = 16, style }) => (
  <div style={{ fontFamily: mono, fontSize: size, letterSpacing: "0.16em", textTransform: "uppercase", color, display: "flex", alignItems: "center", gap: 12, ...style }}>
    <span style={{ width: 9, height: 9, background: dot }} />{children}
  </div>
);

/** Fade, rise and un-blur for any block. */
export const In: React.FC<{ at: number; dur?: number; y?: number; x?: number; children: React.ReactNode; style?: React.CSSProperties; out?: number }> = ({ at, dur = 16, y = 26, x = 0, children, style, out }) => {
  const f = useCurrentFrame();
  const p = interpolate(f, [at, at + dur], [0, 1], { ...clamp, easing: expo });
  const o = out != null ? interpolate(f, [out, out + 10], [1, 0], clamp) : 1;
  return <div style={{ opacity: p * o, transform: `translate(${(1 - p) * x}px, ${(1 - p) * y}px)`, filter: p < 1 ? `blur(${(1 - p) * 7}px)` : undefined, ...style }}>{children}</div>;
};

/** A card that pops in at `at`. */
export const Card: React.FC<{ at: number; left: number; top: number; width: number; light?: boolean; accent?: string; children: React.ReactNode; style?: React.CSSProperties; out?: number }> = ({ at, left, top, width, light, accent = C.gold, children, style, out }) => {
  const f = useCurrentFrame();
  const p = pop(f, at);
  const o = interpolate(f, [at, at + 8], [0, 1], clamp) * (out != null ? interpolate(f, [out, out + 10], [1, 0], clamp) : 1);
  return (
    <div style={{
      position: "absolute", left, top, width, opacity: o, transform: `translateY(${(1 - p) * 28}px) scale(${0.94 + 0.06 * p})`, transformOrigin: "50% 100%",
      background: light ? "rgba(250,247,240,0.96)" : "rgba(22,20,16,0.94)", color: light ? C.paperInk : C.bone, padding: "22px 26px", borderRadius: 6,
      boxShadow: light ? "0 0 0 1px rgba(28,26,22,0.10), 0 26px 60px rgba(60,45,10,0.14)" : "0 0 0 1px rgba(236,229,214,0.10), 0 30px 70px rgba(0,0,0,0.5)",
      borderTop: `3px solid ${accent}`, fontFamily: sans, ...style,
    }}>{children}</div>
  );
};

/** A rubber-stamp verdict that slams in at `at`, as on the site's memos. */
export const Stamp: React.FC<{ at: number; text: string; color: string; rot?: number; size?: number; style?: React.CSSProperties }> = ({ at, text, color, rot = -6, size = 40, style }) => {
  const f = useCurrentFrame();
  const s = interpolate(f, [at, at + 8], [2.4, 1], { ...clamp, easing: expo });
  const o = interpolate(f, [at, at + 4], [0, 1], clamp);
  return (
    <div style={{ display: "inline-block", opacity: o, transform: `scale(${s}) rotate(${rot}deg)`, border: `${size * 0.1}px solid ${color}`, color, fontFamily: mono, fontWeight: 600, fontSize: size, letterSpacing: "0.14em", padding: `${size * 0.16}px ${size * 0.42}px`, borderRadius: size * 0.08, ...style }}>{text}</div>
  );
};

/** A soft radial glow that breathes. */
export const Glow: React.FC<{ x: string; y: string; color: string; size?: string; strength?: number }> = ({ x, y, color, size = "50% 50%", strength = 1 }) => {
  const f = useCurrentFrame();
  const b = 0.85 + 0.15 * Math.sin(f / 40);
  return <div style={{ position: "absolute", inset: 0, background: `radial-gradient(${size} at ${x} ${y}, ${color}, transparent 70%)`, opacity: b * strength }} />;
};

/** The site's fine grid, faint. */
export const GridBg: React.FC<{ color?: string; size?: number; opacity?: number }> = ({ color = "rgba(236,229,214,0.05)", size = 80, opacity = 1 }) => (
  <div style={{ position: "absolute", inset: 0, opacity, backgroundImage: `linear-gradient(${color} 1px, transparent 1px), linear-gradient(90deg, ${color} 1px, transparent 1px)`, backgroundSize: `${size}px ${size}px` }} />
);

/** A partner logo, unaltered, on an optional chip. */
export const Logo: React.FC<{ src: string; h: number; style?: React.CSSProperties; chip?: "light" | "dark"; pad?: number }> = ({ src, h, style, chip, pad = 14 }) => (
  <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", ...(chip ? { background: chip === "light" ? "#f6f2e9" : "#16140f", padding: `${pad}px ${pad * 1.4}px`, borderRadius: 8, boxShadow: chip === "light" ? "0 0 0 1px rgba(28,26,22,0.08)" : "0 0 0 1px rgba(236,229,214,0.10)" } : {}), ...style }}>
    <Img src={staticFile(src)} style={{ height: h, width: "auto", display: "block" }} />
  </div>
);

export const easeIn = (f: number, a: number, d = 18) => interpolate(f, [a, a + d], [0, 1], { ...clamp, easing: expo });

export const short = (h: string, a = 10, b = 8) => `${h.slice(0, a)}…${h.slice(-b)}`;

type EvmTx = { what: string; network: string; hash: string; blockNumber: number; timestampISO: string; from: string; to: string; status: string; transfers: { symbol: string; amount: string; from: string; to: string }[]; explorer: string };
type SolTx = { what: string; network: string; signature: string; slot: number; timestampISO: string; status: string; explorer: string };
export const OC = onchain as unknown as {
  readAt: string;
  evm: Record<string, EvmTx>;
  solana: Record<string, SolTx>;
  truvian: { stats: { preflightsRun: number; telegraphRequests: number; telegraphLedger: { spentUsd: number; chargedUsd: number }; readAt: string } };
  telegraph: { evaluators: Record<string, { intent: string; champion: boolean; score: number }>; miners: Record<string, { slug: string; intents: string[] }> };
};
export const evm = (k: string) => OC.evm[k];
/** "15:47:03 UTC" from an ISO time. */
export const utc = (iso: string) => `${iso.slice(11, 19)} UTC`;
export const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Big headline, Inter Tight, tight tracking. */
export const Head: React.FC<{ children: React.ReactNode; size?: number; style?: React.CSSProperties }> = ({ children, size = 92, style }) => (
  <div style={{ fontFamily: display, fontWeight: 400, fontSize: size, letterSpacing: "-0.04em", lineHeight: 1.02, ...style }}>{children}</div>
);
export const Ser: React.FC<{ children: React.ReactNode; color?: string; style?: React.CSSProperties }> = ({ children, color = C.goldSoft, style }) => (
  <span style={{ fontFamily: serif, fontStyle: "italic", fontWeight: 400, color, letterSpacing: "-0.01em", ...style }}>{children}</span>
);
