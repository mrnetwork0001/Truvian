import React from "react";
import { Img, staticFile, useCurrentFrame } from "remotion";
import { Flap, K, Line, Meta, Panel, Pill, Ring, Row, Shot, Tile, ease, springAt } from "../ui/v2";
import { useCue } from "./common";

/** The sponsor use cases, figures from the repo write-ups (nemo/, cases/, statseeker/, campaigns/). */
export const UseCases: React.FC = () => {
  const { rel } = useCue("usecases");
  const f = useCurrentFrame();
  const s2 = rel("A") - 6, s3 = rel("A", 1) - 6, s4 = rel("Network") - 6, s5 = rel("Checked") - 6;
  const dots = (n: number, on: number, at: number, color: string, y: number, label: string) => (
    <div style={{ position: "absolute", left: 460, top: y, display: "flex", alignItems: "center", gap: 14 }}>
      <div style={{ width: 230, fontSize: 26, color: K.inkDark }}>{label}</div>
      {Array.from({ length: n }, (_, i) => {
        const p = springAt(f, at + i * 2, 15, 170);
        return <div key={i} style={{ width: 54, height: 54, borderRadius: 27, background: i < on ? color : "transparent", boxShadow: `inset 0 0 0 2px ${i < on ? color : "#d6d3cb"}`, transform: `scale(${0.4 + 0.6 * p})`, opacity: Math.min(1, p * 1.5) }} />;
      })}
    </div>
  );
  return (
    <>
      <Shot from={0} to={s2} mode="light">
        <Ring logos={["logos/nvidia.svg", "logos/hunyuan.svg", "logos/bytedance.svg", "logos/ethereum.svg", "logos/virtuals.svg", "logos/monad.svg", "logos/solana.svg"]} cx={960} cy={500} r={300} at={4} mode="light" size={96} every={2} />
        <Flap value="44" at={rel("forty-four") - 6} mode="light" size={130} x="center" y={430} />
        <Line text="sponsor use cases, built." at={rel("sponsors'")} every={4} mode="light" y={870} size={48} />
      </Shot>
      <Shot from={s2} to={s3} mode="dark">
        <Line text="A NeMo agent stops guessing." at={rel("NeMo") - 4} every={4} mode="dark" y={170} size={52} />
        <Panel mode="dark" x={460} y={320} w={1000} at={s2 + 4} title="ETH price" meta="NVIDIA #23 · NeMo Agent Toolkit" icon={<Tile src="logos/nvidia.svg" size={40} mode="dark" />}>
          <Row mode="dark" at={s2 + 14} done={rel("guessing") - 2} state="no" label="Nemotron alone" value="about $3,500" />
          <Row mode="dark" at={rel("prices.") - 8} done={rel("prices.") + 4} state="ok" label="Through Telegraph, with a receipt" value="$1,659" strong />
        </Panel>
      </Shot>
      <Shot from={s3} to={s4} mode="light">
        <Line text="A Hunyuan investigator: 9 of 12 right, not 4." at={rel("Hunyuan") - 6} every={4} mode="light" y={190} size={52} />
        {dots(12, 9, rel("nine") - 8, K.inkDark, 430, "with Telegraph")}
        {dots(12, 4, rel("not") - 6, "#b9b6ae", 540, "model alone")}
        <div style={{ position: "absolute", left: 0, right: 0, top: 690, textAlign: "center", opacity: ease(f, rel("twelve,")) }}><Meta mode="light">Tencent #30 #31 #33 · 12 example cases built on real transactions and CVEs</Meta></div>
      </Shot>
      <Shot from={s4} to={s5} mode="dark">
        <Line text="Network intelligence for Statseeker." at={rel("Network") - 2} every={4} mode="dark" y={200} size={52} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 380, display: "flex", justifyContent: "center", gap: 120 }}>
          {[["91.7%", "root causes found", true], ["83.3%", "with rules alone", false]].map(([v, l, b], i) => (
            <div key={v as string} style={{ textAlign: "center", opacity: ease(f, s4 + 8 + i * 6) }}>
              <div style={{ fontSize: 130, letterSpacing: "-0.05em", color: b ? K.ink : K.gray }}>{v}</div>
              <Meta mode="dark">{l}</Meta>
            </div>
          ))}
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 720, textAlign: "center", opacity: ease(f, s4 + 18) }}><Meta mode="dark">Statseeker #39 to #44 · Nemotron investigator · the network is simulated</Meta></div>
      </Shot>
      <Shot from={s5} mode="light">
        <Line text="Ad campaigns on Seed, every number checked." at={rel("Checked")} every={4} mode="light" y={110} size={48} />
        {[["campaign/ad-2.jpg", "accepted", false], ["campaign/ad-1.jpg", "refused: shows “200”, not a researched fact", true]].map(([src, l, bad], i) => {
          const p = springAt(f, s5 + 6 + i * 8, 16, 140);
          return (
            <div key={src as string} style={{ position: "absolute", left: 470 + i * 520, top: 240, width: 460, opacity: Math.min(1, p * 1.4), transform: `translateY(${(1 - p) * 24}px)` }}>
              <Img src={staticFile(src as string)} style={{ width: 460, height: 460, borderRadius: 18, objectFit: "cover", boxShadow: "0 0 0 1px #e3e0d8", filter: bad && f > s5 + 30 ? "grayscale(0.7) brightness(0.85)" : undefined }} />
              <div style={{ marginTop: 16, opacity: ease(f, s5 + 24 + i * 8) }}><Pill mode="light" style={bad ? { background: K.red, color: "#fff", boxShadow: "none" } : { background: K.inkDark, color: K.ink, boxShadow: "none" }}>{l}</Pill></div>
            </div>
          );
        })}
        <div style={{ position: "absolute", left: 0, right: 0, top: 820, textAlign: "center", opacity: ease(f, s5 + 30) }}><Meta mode="light">ByteDance #04 · Seed 2.0 Lite plans, Seedream renders · Aave campaign, Nov 30, placed nowhere</Meta></div>
      </Shot>
    </>
  );
};
