import React from "react";
import { useCurrentFrame } from "remotion";
import { Browser, markOf } from "../ui/Footage";
import { K, Line, Meta, Shot, Tile, ease, springAt } from "../ui/v2";
import { useCue } from "./common";
import { Settle } from "./kit";

/** The mainnet plan, as a line of four stops, then the live roadmap. */
export const Next: React.FC = () => {
  const { rel } = useCue("next");
  const f = useCurrentFrame();
  const stops = [
    { at: rel("Real"), t: "Real USDC over x402 on Base", logos: ["logos/x402.svg", "logos/base.png"] },
    { at: rel("Solana"), t: "Solana settlement with per-customer limits", logos: ["logos/solana.svg"] },
    { at: rel("Memos"), t: "Memos anchored on chain", logos: [] as string[] },
    { at: rel("API"), t: "API keys for every team", logos: [] as string[] },
  ];
  const lineP = ease(f, rel("Real") - 10, rel("team.") - rel("Real") + 10);
  return (
    <Shot from={0} mode="dark">
      <Line text="Next: mainnet." at={rel("Next")} every={6} mode="dark" y={170} size={64} accent={{ "mainnet.": K.gold }} />
      <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0 }}>
        <line x1={200} x2={1720} y1={520} y2={520} stroke="#2a2a28" strokeWidth={2} />
        <line x1={200} x2={200 + 1520 * lineP} y1={520} y2={520} stroke={K.ink} strokeWidth={2} />
      </svg>
      {stops.map((s, i) => {
        const x = 200 + (i + 0.5) * (1520 / 4);
        const p = springAt(f, s.at - 6, 15, 160);
        const lit = f >= s.at - 2;
        return (
          <div key={i}>
            <div style={{ position: "absolute", left: x - 14, top: 506, width: 28, height: 28, borderRadius: 14, background: lit ? K.ink : K.black, boxShadow: `inset 0 0 0 2px ${lit ? K.ink : "#3a3a37"}` }} />
            <div style={{ position: "absolute", left: x - 180, top: 570, width: 360, textAlign: "center", opacity: Math.min(1, p * 1.4), transform: `translateY(${(1 - p) * 16}px)` }}>
              <Meta mode="dark">step {i + 1}</Meta>
              <div style={{ fontSize: 30, letterSpacing: "-0.02em", marginTop: 8, lineHeight: 1.2 }}>{s.t}</div>
              <div style={{ marginTop: 16, display: "flex", justifyContent: "center", gap: 12 }}>{s.logos.map((l) => <Tile key={l} src={l} size={64} mode="light" />)}</div>
            </div>
          </div>
        );
      })}
      <div style={{ position: "absolute", left: 0, right: 0, top: 880, textAlign: "center", opacity: ease(f, rel("team.") + 4) }}><Meta mode="dark">planned, in this order · today everything runs on testnets, token facts read from mainnets</Meta></div>
    </Shot>
  );
};
void Browser; void markOf; void Settle;
