import React from "react";
import { useCurrentFrame } from "remotion";
import { Browser } from "../ui/Footage";
import { Flap, K, Line, Meta, Plates, Shot, Tile, ease, springAt } from "../ui/v2";
import { OC, useCue } from "./common";
import { Settle } from "./kit";

const ev = OC.telegraph.evaluators;

/** All three tracks: we answer (four miners), we judge (two champions), we use (twelve desks). */
export const Tracks: React.FC = () => {
  const { rel } = useCue("tracks");
  const f = useCurrentFrame();
  const s2 = rel("We", 1) - 6, s3 = rel("We", 2) - 6, s4 = rel("And", 2) - 6;
  const miners = [
    { at: rel("on-chain"), logo: "logos/ethereum.svg", id: "6194", t: "On-chain truth", m: "six intents · 14 EVM chains and Solana" },
    { at: rel("NVIDIA,"), logo: "logos/nvidia.svg", id: "6234", t: "Translation on NVIDIA", m: "Nemotron 3.5 Super 120B" },
    { at: rel("Tencent"), logo: "logos/hunyuan.svg", id: "6266", t: "Translation on Tencent", m: "Hunyuan HY-MT2 7B" },
    { at: rel("ByteDance."), logo: "logos/bytedance.svg", id: "6267", t: "Translation on ByteDance", m: "Seed 2.0 Lite" },
  ];
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <Line text="We cover all of Telegraph." at={rel("We")} every={5} mode="dark" y={460} />
      </Shot>
      <Shot from={s2} to={s3} mode="light">
        <Line text="We answer." at={rel("answer,") - 4} every={5} mode="light" x={160} y={150} align="left" width={800} />
        <div style={{ position: "absolute", left: 160, top: 230 }}><Meta mode="light">four miners on Telegraph's devnode</Meta></div>
        {miners.map((m, i) => {
          const p = springAt(f, m.at - 8, 16, 150);
          return (
            <div key={m.id} style={{ position: "absolute", left: 160 + (i % 2) * 820, top: 360 + Math.floor(i / 2) * 230, display: "flex", gap: 26, alignItems: "center", opacity: Math.min(1, p * 1.4), transform: `translateY(${(1 - p) * 20}px)` }}>
              <Tile src={m.logo} size={120} mode="light" />
              <div>
                <Meta mode="light">miner {m.id}</Meta>
                <div style={{ fontSize: 40, letterSpacing: "-0.02em", marginTop: 4 }}>{m.t}</div>
                <div style={{ fontSize: 22, color: K.grayDark, marginTop: 2 }}>{m.m}</div>
              </div>
            </div>
          );
        })}
      </Shot>
      <Shot from={s3} to={s4} mode="dark">
        <Line text="We judge." at={rel("judge,") - 4} every={5} mode="dark" x={160} y={150} align="left" width={800} />
        <div style={{ position: "absolute", left: 160, top: 230 }}><Meta mode="dark">two champion evaluators, judging other teams' miners</Meta></div>
        {[["312", "SMART_CONTRACT_AUDIT", ev["312"].score], ["316", "CORPORATE_REGISTRY_LOOKUP", ev["316"].score]].map(([id, it, sc], i) => (
          <div key={id as string}>
            <div style={{ position: "absolute", left: 160, top: 360 + i * 230, opacity: ease(f, s3 + 10 + i * 10) }}>
              <Meta mode="dark">id {id} · champion</Meta>
              <div style={{ fontSize: 30, marginTop: 6 }}>{it}</div>
            </div>
            <Flap value={`${((sc as number) * 100).toFixed(2)}%`.replace("%", "")} at={s3 + 14 + i * 10} mode="dark" size={60} x={160} y={440 + i * 230} stagger={2} spinFrames={14} />
          </div>
        ))}
        <Settle at={s3 + 20}>
          <Browser name="champ" url="anjoman.ai/dashboard/explore/wasm/312" width={820} left={950} top={300} startFrom={20} cams={[{ f: 0, rect: { x: 1040, y: 150, w: 560, h: 300 }, z: 2.4 }]} />
        </Settle>
      </Shot>
      <Shot from={s4} mode="light">
        <Plates x={960} y={560} w={150} mode="light" gap={26} at={s4 - 4} />
        <Line text="And we use it, every day." at={rel("And", 2)} every={5} mode="light" y={760} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 850, textAlign: "center", opacity: ease(f, rel("use") + 6) }}><Meta mode="light">twelve desks on truvian.xyz</Meta></div>
      </Shot>
    </>
  );
};
