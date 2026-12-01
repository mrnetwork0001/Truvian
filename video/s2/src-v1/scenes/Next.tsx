import React from "react";
import { Sequence } from "remotion";
import { C, mono } from "../theme";
import { Browser, markOf } from "../ui/Footage";
import { Fill, GridBg, In, Kicker, Logo, Ser, easeIn, useCue } from "./common";

/** Light: the mainnet plan, from the live roadmap. */
export const Next: React.FC = () => {
  const { f, rel } = useCue("next");
  const items = [
    { at: rel("Real"), logos: ["logos/x402.svg", "logos/base.png"], t: "Real USDC over x402 on Base" },
    { at: rel("Solana"), logos: ["logos/solana.svg"], t: "Solana settlement with per-customer limits" },
    { at: rel("Memos"), logos: [], t: "Memos anchored on chain" },
    { at: rel("API"), logos: [], t: "API keys and per-key limits for every team" },
  ];
  return (
    <Fill bg={C.paper} color={C.paperInk}>
      <GridBg color="rgba(28,26,22,0.05)" />
      <div style={{ position: "absolute", left: 110, top: 100 }}><In at={0}><Kicker color="rgba(28,26,22,0.55)" dot={C.goldOnPaper}>Roadmap · truvian.xyz/#roadmap</Kicker></In></div>
      <div style={{ position: "absolute", left: 110, top: 150, fontSize: 84, letterSpacing: "-0.05em" }}><In at={rel("Next") - 4}>Next: <Ser color={C.goldOnPaper}>mainnet.</Ser></In></div>
      <div style={{ position: "absolute", left: 110, top: 340, width: 760 }}>
        {items.map((it, i) => {
          const p = easeIn(f, it.at - 6, 18);
          return (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 20, padding: "22px 0", borderTop: "1px solid rgba(28,26,22,0.14)", opacity: 0.2 + 0.8 * p, transform: `translateX(${(1 - p) * -24}px)` }}>
              <div style={{ width: 34, height: 34, borderRadius: 17, border: `2px solid ${C.goldOnPaper}`, color: C.goldOnPaper, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: mono, fontSize: 16 }}>{i + 1}</div>
              <div style={{ fontSize: 32, letterSpacing: "-0.025em", flex: 1 }}>{it.t}</div>
              {it.logos.map((l) => <Logo key={l} src={l} h={l.includes("x402") ? 24 : 32} />)}
            </div>
          );
        })}
        <div style={{ marginTop: 20, fontSize: 19, color: C.paperDim, opacity: easeIn(f, rel("team.") + 4) }}>Planned, in this order. Today everything runs on testnets, with token facts read from mainnets.</div>
      </div>
      <Sequence from={0} layout="none">
        <Browser name="roadmap" url="truvian.xyz/#roadmap" width={900} left={930} top={300} light startFrom={Math.max(0, markOf("roadmap", "roadmap.launch") - (rel("Real") - 6))}
          cams={[{ f: 0, rect: { x: 150, y: 230, w: 1100, h: 440 }, z: 1.25 }]} />
      </Sequence>
    </Fill>
  );
};
