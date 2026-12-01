import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { C, mono, sans, serif } from "./theme";
import { Stack } from "./ui/Stack";

/** YouTube thumbnail: the line, the logo, the stack and the real verdict from memo Py5ehwTL. */
export const Poster: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg, color: C.bone, fontFamily: sans, overflow: "hidden" }}>
    <AbsoluteFill style={{ background: "radial-gradient(45% 60% at 76% 50%, rgba(202,165,61,0.35), transparent 70%)" }} />
    <Stack x={1430} y={600} w={250} gap={36} glow={0.9} at={-100} />
    <div style={{ position: "absolute", left: 1250, top: 760, padding: "12px 26px", border: `6px solid ${C.reject}`, color: C.reject, fontFamily: mono, fontWeight: 600, fontSize: 56, letterSpacing: "0.14em", transform: "rotate(-7deg)", background: "rgba(13,12,10,0.85)" }}>REJECT</div>
    <Img src={staticFile("brand/truvian-header.png")} style={{ position: "absolute", left: 80, top: 70, height: 120 }} />
    <div style={{ position: "absolute", left: 84, top: 300, fontWeight: 600, fontSize: 176, lineHeight: 0.92, letterSpacing: "-0.06em" }}>
      <div>Decide</div>
      <div>before you</div>
      <div style={{ fontFamily: serif, fontStyle: "italic", fontWeight: 400, color: C.goldSoft }}>act.</div>
    </div>
    <div style={{ position: "absolute", left: 90, top: 930, fontSize: 40, letterSpacing: "-0.02em", color: C.boneDim }}>AI agents, checked against the chain. Built on Telegraph.</div>
  </AbsoluteFill>
);
