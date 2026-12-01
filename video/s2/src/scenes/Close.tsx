import React from "react";
import { Img, interpolate, staticFile, useCurrentFrame } from "remotion";
import { clamp } from "../ui/motion";
import { K, Line, Meta, Plates, Shot, Tile, ease } from "../ui/v2";
import { useCue } from "./common";

/** The close, on off-white: the plates lock into the logo, the line, the URL, the partners. */
export const Close: React.FC = () => {
  const { rel } = useCue("close");
  const f = useCurrentFrame();
  const t = rel("Truvian.");
  const gap = interpolate(f, [0, t], [60, 0], { ...clamp, easing: (x) => 1 - Math.pow(1 - x, 3) });
  const logo = ease(f, t + 2, 14);
  return (
    <Shot from={0} mode="light">
      <div style={{ opacity: 1 - logo }}><Plates x={960} y={420} w={100} mode="light" gap={gap} at={-20} /></div>
      <Img src={staticFile("brand/truvian-header-light.png")} style={{ position: "absolute", left: 960 - 300, top: 300, width: 600, opacity: logo }} />
      <Line text="Decide before you act." at={rel("Decide")} times={[rel("Decide"), rel("before"), rel("you"), rel("act.")]} mode="light" y={540} size={56} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 640, textAlign: "center", opacity: ease(f, rel("act.") + 8) }}><Meta mode="light" style={{ fontSize: 22, color: K.inkDark }}>truvian.xyz</Meta></div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 900, display: "flex", justifyContent: "center", gap: 18, opacity: ease(f, rel("act.") + 16) }}>
        {["telegraph.png", "nvidia.svg", "hunyuan.svg", "bytedance.svg", "statseeker.png", "ethereum.svg", "base.png", "solana.svg", "monad.svg", "virtuals.svg"].map((l) => <Tile key={l} src={`logos/${l}`} size={56} mode="light" />)}
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 980, textAlign: "center", opacity: ease(f, rel("act.") + 20) }}><Meta mode="light">Telegraph Season II · miner · evaluator · apps</Meta></div>
    </Shot>
  );
};
