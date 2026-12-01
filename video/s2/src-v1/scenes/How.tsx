import React from "react";
import { interpolate } from "remotion";
import { C, mono, sans } from "../theme";
import { clamp, expo } from "../ui/motion";
import { Stack } from "../ui/Stack";
import memos from "../../data/memos.json";
import { Fill, GridBg, In, Kicker, Stamp, Ser, easeIn, useCue } from "./common";

const memo = (memos as any)["Py5ehwTL"];

/** Light: read, buy, rule, sign, as the three plates of the mark, then the signed memo. */
export const How: React.FC = () => {
  const { f, rel } = useCue("how");
  const tReads = rel("reads"), tBuys = rel("buys"), tRules = rel("rules"), tSigns = rel("signs");
  const gap = interpolate(f, [tSigns - 6, tSigns + 10], [64, 0], { ...clamp, easing: expo });
  const lines = [
    { at: rel("token") - 4, t: "a token is bought," },
    { at: rel("company") - 4, t: "a company is paid," },
    { at: rel("agent's") - 4, t: "an agent's work is accepted," },
  ];
  return (
    <Fill bg={C.paper} color={C.paperInk}>
      <GridBg color="rgba(28,26,22,0.05)" />
      <div style={{ position: "absolute", left: 120, top: 120 }}><In at={0}><Kicker color="rgba(28,26,22,0.55)" dot={C.goldOnPaper}>How a decision is made</Kicker></In></div>
      <div style={{ position: "absolute", left: 120, top: 175, fontSize: 64, letterSpacing: "-0.04em", lineHeight: 1.12 }}>
        <In at={rel("Before") - 4}>Before</In>
        {lines.map((l, i) => <In key={i} at={l.at}><span style={{ color: C.paperDim }}>{l.t}</span></In>)}
      </div>
      <div style={{ position: "absolute", left: 120, top: 520, width: 760 }}>
        {[
          { at: tReads, n: "1", h: "Read the chain first", s: "contracts, balances, supply, authorities · free" },
          { at: tBuys, n: "2", h: "Buy only what it cannot say", s: "one paid ask to Telegraph per fact, with a receipt" },
          { at: tRules, n: "3", h: "Fixed, public rules decide", s: "a missing answer can never clear anything" },
          { at: tSigns, n: "4", h: "Sign the result", s: "an EIP-191 memo anyone can re-verify" },
        ].map((r, i) => {
          const p = easeIn(f, r.at - 6, 18);
          return (
            <div key={i} style={{ display: "flex", gap: 22, alignItems: "baseline", marginBottom: 26, opacity: 0.25 + 0.75 * p, transform: `translateX(${(1 - p) * -24}px)` }}>
              <span style={{ fontFamily: mono, fontSize: 18, color: C.goldOnPaper, width: 22 }}>{r.n}</span>
              <div>
                <div style={{ fontSize: 38, letterSpacing: "-0.03em" }}>{r.h}</div>
                <div style={{ fontSize: 20, color: C.paperDim, marginTop: 4 }}>{r.s}</div>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 0, top: 0 }}>
        <Stack x={1290} y={720} w={230} gap={gap} at={tReads - 30} every={Math.max(8, (tBuys - tReads) / 2)} glow={easeIn(f, tBuys, 20)}
          labels={["the chain", "Telegraph's evidence", "the decision"]}
          labelP={[easeIn(f, tReads, 14) * (1 - easeIn(f, tSigns, 10)), easeIn(f, tBuys, 14) * (1 - easeIn(f, tSigns, 10)), easeIn(f, tRules, 14) * (1 - easeIn(f, tSigns, 10))]}
          labelColor={C.paperInk} labelFont={sans} />
      </div>
      <div style={{ position: "absolute", left: 1080, top: 190, width: 600, padding: "20px 24px", background: "#faf6ec", borderRadius: 4, boxShadow: "0 0 0 1px rgba(28,26,22,0.1), 0 30px 60px rgba(60,45,10,0.16)", opacity: easeIn(f, tSigns + 2, 16), transform: `translateY(${(1 - easeIn(f, tSigns + 2, 16)) * 30}px)` }}>
        <div style={{ fontFamily: mono, fontSize: 13, letterSpacing: "0.14em", color: C.paperDim }}>TRUVIAN SHIELD · SIGNED DECISION MEMO · {memo.id}</div>
        <div style={{ marginTop: 12, fontFamily: mono, fontSize: 16, lineHeight: 1.8, color: C.paperInk }}>
          <div>sha256 {memo.sha256.slice(0, 24)}…</div>
          <div>signer {memo.signer.slice(0, 6)}…{memo.signer.slice(-4)} · EIP-191</div>
        </div>
        <div style={{ position: "absolute", right: 22, top: 40 }}><Stamp at={tSigns + 12} text="SIGNED" color={C.goldOnPaper} size={24} rot={-6} /></div>
      </div>
      <div style={{ position: "absolute", left: 1090, top: 860, fontSize: 30, letterSpacing: "-0.02em", opacity: easeIn(f, tSigns + 18) }}>Three plates, <Ser color={C.goldOnPaper}>one decision.</Ser></div>
    </Fill>
  );
};
