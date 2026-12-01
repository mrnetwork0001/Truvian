import React from "react";
import { Img, interpolate, staticFile } from "remotion";
import { C, mono, sans } from "../theme";
import { clamp, expo } from "../ui/motion";
import { Stack } from "../ui/Stack";
import { Words } from "../ui/Words";
import { Fill, Glow, GridBg, easeIn, useCue } from "./common";

/** The close: the stack locks into the logo, the line, the URL and the event. */
export const Close: React.FC = () => {
  const { f, rel } = useCue("close");
  const tName = rel("Truvian.");
  const gap = interpolate(f, [0, tName], [50, 0], { ...clamp, easing: expo });
  const logo = easeIn(f, tName, 18);
  return (
    <Fill bg={C.bg}>
      <GridBg opacity={0.45} />
      <Glow x="50%" y="38%" color="rgba(202,165,61,0.22)" size="40% 40%" />
      <div style={{ opacity: 1 - logo }}><Stack x={960} y={420} w={120} gap={gap} at={-24} every={4} glow={0.6} /></div>
      <Img src={staticFile("brand/truvian-header.png")} style={{ position: "absolute", left: 960 - 400, top: 250, width: 800, opacity: logo, transform: `scale(${0.92 + 0.08 * logo})` }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 520, textAlign: "center", fontFamily: sans, fontSize: 92, letterSpacing: "-0.05em", color: C.bone }}>
        <Words text="Decide before you act." at={rel("Decide") - 4} every={5} accent={{ "act.": C.goldSoft }} />
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 690, textAlign: "center", fontFamily: mono, fontSize: 34, letterSpacing: "0.04em", color: C.goldSoft, opacity: easeIn(f, rel("act.") + 6) }}>truvian.xyz</div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 800, display: "flex", justifyContent: "center", alignItems: "center", gap: 18, opacity: easeIn(f, rel("act.") + 16) }}>
        <Img src={staticFile("logos/telegraph.png")} style={{ height: 40 }} />
        <span style={{ fontFamily: mono, fontSize: 18, letterSpacing: "0.14em", color: C.boneDim }}>TELEGRAPH SEASON II · MINER · EVALUATOR · APPS</span>
      </div>
    </Fill>
  );
};
