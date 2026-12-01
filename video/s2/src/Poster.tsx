import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { mono, sans } from "./theme";
import { K, Plates } from "./ui/v2";

/** YouTube thumbnail in the film's v3 look: black, the three plates, the line, and the real verdict from memo Py5ehwTL. */
export const Poster: React.FC = () => (
  <AbsoluteFill style={{ background: K.black, color: K.ink, fontFamily: sans, overflow: "hidden" }}>
    <Plates x={1430} y={600} w={230} mode="dark" gap={34} at={-200} />
    <div style={{ position: "absolute", left: 1215, top: 800, padding: "10px 28px", border: `7px solid ${K.red}`, borderRadius: 10, color: K.red, fontFamily: mono, fontWeight: 600, fontSize: 64, letterSpacing: "0.12em", transform: "rotate(-7deg)" }}>REJECT</div>
    <Img src={staticFile("brand/truvian-header.png")} style={{ position: "absolute", left: 90, top: 80, height: 110 }} />
    <div style={{ position: "absolute", left: 90, top: 330, fontWeight: 500, fontSize: 168, lineHeight: 0.95, letterSpacing: "-0.055em" }}>
      <div>Decide</div>
      <div>before you</div>
      <div style={{ color: K.gold }}>act.</div>
    </div>
    <div style={{ position: "absolute", left: 96, top: 930, fontSize: 40, letterSpacing: "-0.02em", color: K.gray }}>AI agents, checked against the chain. Built on Telegraph.</div>
  </AbsoluteFill>
);
