import React from "react";
import { Sequence } from "remotion";
import { C, mono } from "../theme";
import { Browser, markOf } from "../ui/Footage";
import memos from "../../data/memos.json";
import { Fill, GridBg, In, Kicker, Stamp, Ser, easeIn, useCue } from "./common";

const gx = (memos as any)["Py5ehwTL"].memo;
const sanction = gx.findings.find((x: any) => x.title.startsWith("Counterparty matches"));

/** Dark: the twelve desks (live switcher), then the Garantex payment memo, REJECT. */
export const Desks: React.FC = () => {
  const { f, rel } = useCue("desks");
  const tToken = rel("Token"), tOn = rel("On"), tSan = rel("Sanctions"), tReg = rel("Registry"), tRej = rel("Rejected,");
  const deskStart = Math.max(0, markOf("desks", "desks.preflight") - (tToken - 4));
  const memoAt = tOn - 10;
  return (
    <Fill bg={C.bg}>
      <GridBg opacity={0.5} />
      <div style={{ position: "absolute", left: 110, top: 70 }}><In at={0}><Kicker>Truvian Shield · truvian.xyz</Kicker></In></div>
      <div style={{ position: "absolute", left: 110, top: 104, fontSize: 60, letterSpacing: "-0.04em" }}>
        <In at={rel("Twelve") - 4}>Twelve <Ser>desks.</Ser></In>
      </div>
      <Sequence from={0} durationInFrames={memoAt + 14} layout="none">
        <Browser name="desks" url="truvian.xyz/#desks" width={1480} left={220} top={210} startFrom={deskStart} exit={memoAt}
          cams={[{ f: 0, rect: { x: 140, y: 120, w: 1320, h: 700 }, z: 1.12 }]} />
      </Sequence>
      <Sequence from={memoAt} layout="none">
        <Browser name="memo" url="truvian.xyz/preflight?m=Py5ehwTL" width={1180} left={110} top={210} startFrom={130} stopAt={232}
          cams={[{ f: 0, rect: { x: 100, y: 120, w: 1400, h: 760 }, z: 1.0 }, { f: tSan - memoAt, rect: { x: 100, y: 150, w: 1150, h: 600 }, z: 1.22 }]} />
      </Sequence>
      <div style={{ position: "absolute", left: 1340, top: 230, width: 470 }}>
        <In at={tOn - 2}><Kicker>Nov 25 · 11:14 UTC · settlement on Solana</Kicker></In>
        <In at={tOn + 6}><div style={{ marginTop: 16, fontSize: 36, letterSpacing: "-0.03em", lineHeight: 1.15 }}>Pay 1 test token to Garantex Europe OU?</div></In>
        {[
          { at: tSan, k: "SANCTIONS", v: "US OFAC SDN match", s: "OpenSanctions US OFAC Index · rank 1 · $0.01" },
          { at: tReg, k: "REGISTRY", v: "Not active (Estonia)", s: "Praman Desk · rank 1 · $0.01" },
        ].map((r, i) => (
          <div key={i} style={{ marginTop: 22, padding: "16px 18px", borderLeft: `3px solid ${C.reject}`, background: "rgba(208,100,90,0.08)", opacity: easeIn(f, r.at - 4), transform: `translateX(${(1 - easeIn(f, r.at - 4)) * 30}px)` }}>
            <div style={{ fontFamily: mono, fontSize: 14, letterSpacing: "0.14em", color: C.reject }}>BLOCK · {r.k}</div>
            <div style={{ marginTop: 6, fontSize: 28, letterSpacing: "-0.02em" }}>{r.v}</div>
            <div style={{ marginTop: 4, fontFamily: mono, fontSize: 14, color: C.boneFaint }}>{r.s}</div>
          </div>
        ))}
        <div style={{ marginTop: 34 }}><Stamp at={tRej} text={gx.decision} color={C.reject} size={52} rot={-6} /></div>
        <In at={rel("nothing") - 2}><div style={{ marginTop: 22, fontFamily: mono, fontSize: 16, color: C.boneDim, letterSpacing: "0.04em" }}>payment: not sent · signed memo {(memos as any)["Py5ehwTL"].id}</div></In>
      </div>
      <div style={{ display: "none" }}>{sanction?.title}</div>
    </Fill>
  );
};
