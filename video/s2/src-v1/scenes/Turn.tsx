import React from "react";
import { Img, interpolate, staticFile } from "remotion";
import { C, sans } from "../theme";
import { clamp, expo } from "../ui/motion";
import { Stack } from "../ui/Stack";
import { Words } from "../ui/Words";
import { Fill, Glow, GridBg, easeIn, useCue } from "./common";

/** The turn: the stack locks into Truvian's mark, then the logo and the line. */
export const Turn: React.FC = () => {
  const { f, rel } = useCue("turn");
  const tName = rel("Truvian"), tDecide = rel("Decide");
  const gap = interpolate(f, [0, tName - 2], [70, 0], { ...clamp, easing: expo });
  const stackOut = interpolate(f, [tName + 2, tName + 14], [1, 0], clamp);
  const logo = easeIn(f, tName, 20);
  const ring = interpolate(f, [tName - 2, tName + 40], [0, 1], clamp);
  return (
    <Fill bg={C.bg}>
      <GridBg opacity={0.5} />
      <Glow x="50%" y="40%" color="rgba(202,165,61,0.28)" size="45% 45%" strength={easeIn(f, tName - 4, 20)} />
      <div style={{ position: "absolute", left: 960 - 420, top: 420 - 420, width: 840, height: 840, borderRadius: "50%", border: `2px solid rgba(227,196,111,${0.6 * (1 - ring)})`, transform: `scale(${0.25 + ring * 1.3})` }} />
      <div style={{ opacity: stackOut }}>
        <Stack x={960} y={470} w={150} gap={gap} at={-20} every={5} glow={0.6} />
      </div>
      <Img src={staticFile("brand/truvian-header.png")} style={{ position: "absolute", left: 960 - 441, top: 300, width: 882, opacity: logo, transform: `scale(${0.9 + 0.1 * logo})`, filter: `drop-shadow(0 0 ${36 * logo}px rgba(202,165,61,0.35))` }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 590, textAlign: "center", fontSize: 40, color: C.boneDim, letterSpacing: "-0.02em", opacity: easeIn(f, rel("decision") - 4) }}>
        The decision layer on top of Telegraph.
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 690, textAlign: "center", fontFamily: sans, fontSize: 104, letterSpacing: "-0.05em", color: C.bone }}>
        <Words text="Decide before you act." at={tDecide - 4} every={5} accent={{ "act.": C.goldSoft }} />
      </div>
    </Fill>
  );
};
