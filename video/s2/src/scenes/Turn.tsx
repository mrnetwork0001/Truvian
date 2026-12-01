import React from "react";
import { Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { clamp } from "../ui/motion";
import { K, Line, Plates, Shot, ease } from "../ui/v2";
import { useCue } from "./common";

/** The plates lock, become the logo, then the line. */
export const Turn: React.FC = () => {
  const { rel } = useCue("turn");
  const f = useCurrentFrame();
  const t = rel("Truvian");
  const gap = interpolate(f, [0, t], [90, 0], { ...clamp, easing: (x) => 1 - Math.pow(1 - x, 3) });
  const logo = ease(f, t + 2, 14);
  return (
    <Shot from={0} mode="dark">
      <div style={{ opacity: 1 - logo }}><Plates x={960} y={460} w={120} mode="dark" gap={gap} at={-18} /></div>
      <Img src={staticFile("brand/truvian-header.png")} style={{ position: "absolute", left: 960 - 330, top: 330, width: 660, opacity: logo }} />
      <Line text="The decision layer on top." at={rel("decision") - 4} every={4} mode="dark" y={590} size={40} />
      <Line text="Decide before you act." at={rel("Decide")} times={[rel("Decide"), rel("before"), rel("you"), rel("act.")]} mode="dark" y={700} size={72} accent={{ "act.": K.gold }} />
    </Shot>
  );
};
