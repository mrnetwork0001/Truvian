import React from "react";
import { Sequence } from "remotion";
import { C, mono } from "../theme";
import { Browser } from "../ui/Footage";
import { Stack } from "../ui/Stack";
import { Fill, GridBg, In, Kicker, Logo, OC, Ser, easeIn, useCue } from "./common";

const ev = OC.telegraph.evaluators;

/** Dark: all three Telegraph tracks. We answer (four miners), we judge (two champions), we use (twelve desks). */
export const Tracks: React.FC = () => {
  const { f, rel } = useCue("tracks");
  const tA = rel("answer,"), tJ = rel("judge,"), tU = rel("use");
  const col = (i: number) => 110 + i * 580;
  const Row: React.FC<{ at: number; logo?: string; id: string; t: string; s: string }> = ({ at, logo, id, t, s }) => (
    <div style={{ display: "flex", gap: 16, alignItems: "center", marginTop: 18, opacity: easeIn(f, at - 4), transform: `translateX(${(1 - easeIn(f, at - 4)) * 24}px)` }}>
      <div style={{ width: 54, height: 54, borderRadius: 6, background: "#f6f2e9", display: "flex", alignItems: "center", justifyContent: "center" }}>{logo ? <Logo src={logo} h={30} /> : null}</div>
      <div>
        <div style={{ fontSize: 24, letterSpacing: "-0.02em" }}><span style={{ fontFamily: mono, fontSize: 17, color: C.goldSoft, marginRight: 10 }}>{id}</span>{t}</div>
        <div style={{ fontSize: 16, color: C.boneFaint, marginTop: 2 }}>{s}</div>
      </div>
    </div>
  );
  const Head: React.FC<{ at: number; k: string; n: string; u: string; i: number }> = ({ at, k, n, u, i }) => (
    <div style={{ position: "absolute", left: col(i), top: 200, opacity: easeIn(f, at - 6), transform: `translateY(${(1 - easeIn(f, at - 6)) * 20}px)` }}>
      <div style={{ fontFamily: mono, fontSize: 15, letterSpacing: "0.16em", color: C.boneFaint }}>{k}</div>
      <div style={{ marginTop: 8, fontSize: 84, letterSpacing: "-0.05em", lineHeight: 1 }}>{n} <Ser style={{ fontSize: 56 }}>{u}</Ser></div>
    </div>
  );
  return (
    <Fill bg={C.bg}>
      <GridBg opacity={0.5} />
      <div style={{ position: "absolute", left: 110, top: 90, fontSize: 52, letterSpacing: "-0.04em" }}>
        <In at={rel("cover") - 4}>We cover all of <Ser>Telegraph.</Ser></In>
      </div>
      <Head at={tA} k="WE ANSWER · MINER TRACK" n="4" u="miners" i={0} />
      <div style={{ position: "absolute", left: col(0), top: 330, width: 540 }}>
        <Row at={rel("on-chain")} logo="logos/ethereum.svg" id="6194" t="on-chain truth" s="six intents · 14 EVM chains and Solana" />
        <Row at={rel("NVIDIA,")} logo="logos/nvidia.svg" id="6234" t="translation on NVIDIA" s="Nemotron 3.5 Super 120B" />
        <Row at={rel("Tencent")} logo="logos/hunyuan.svg" id="6266" t="translation on Tencent" s="Hunyuan HY-MT2 7B" />
        <Row at={rel("ByteDance.")} logo="logos/bytedance.svg" id="6267" t="translation on ByteDance" s="Seed 2.0 Lite" />
      </div>
      <Head at={tJ} k="WE JUDGE · EVALUATOR TRACK" n="2" u="champions" i={1} />
      <div style={{ position: "absolute", left: col(1), top: 330, width: 520 }}>
        {[["312", "SMART_CONTRACT_AUDIT", ev["312"].score], ["316", "CORPORATE_REGISTRY_LOOKUP", ev["316"].score]].map(([id, it, sc], i) => (
          <div key={id as string} style={{ marginTop: 18, padding: "14px 18px", background: C.ink2, borderLeft: `3px solid ${C.gold}`, opacity: easeIn(f, tJ + 6 + i * 8), transform: `translateX(${(1 - easeIn(f, tJ + 6 + i * 8)) * 24}px)` }}>
            <div style={{ fontFamily: mono, fontSize: 15, color: C.goldSoft }}>id {id} · CHAMPION</div>
            <div style={{ fontSize: 22, marginTop: 4 }}>{it}</div>
            <div style={{ fontSize: 34, letterSpacing: "-0.03em", marginTop: 4 }}>{((sc as number) * 100).toFixed(2)}% <span style={{ fontSize: 16, color: C.boneFaint }}>on the node's hidden pairs</span></div>
          </div>
        ))}
      </div>
      <Sequence from={tJ + 20} layout="none">
        <Browser name="champ" url="anjoman.ai/dashboard/explore/wasm/312" width={480} left={col(1)} top={640} startFrom={20} cams={[{ f: 0, rect: { x: 1040, y: 150, w: 560, h: 280 }, z: 2.8 }]} />
      </Sequence>
      <Head at={tU} k="WE USE · APPS TRACK" n="12" u="desks" i={2} />
      <div style={{ position: "absolute", left: col(2), top: 340, width: 520, fontSize: 24, color: C.boneDim, lineHeight: 1.4, opacity: easeIn(f, tU + 4) }}>
        Truvian Shield buys from the same network our miners answer in and our evaluators judge.
      </div>
      <div style={{ position: "absolute", left: 0, top: 0, opacity: easeIn(f, tU) }}>
        <Stack x={col(2) + 230} y={700} w={150} gap={30} at={tU} every={5} glow={0.7} />
      </div>
    </Fill>
  );
};
