import React from "react";
import { Sequence } from "remotion";
import { C, mono } from "../theme";
import { Count } from "../ui/Count";
import { Browser, markOf } from "../ui/Footage";
import { Card, Fill, GridBg, In, Kicker, Logo, Ser, easeIn, useCue } from "./common";

/** Light: the sponsor use cases. Figures from the repo's result write-ups (nemo/, cases/, statseeker/, campaigns/). */
export const UseCases: React.FC = () => {
  const { f, rel } = useCue("usecases");
  const tN = rel("NeMo"), tH = rel("Hunyuan"), tS = rel("Statseeker."), tC = rel("Checked");
  const cuts = [
    { at: 0, m: "usecases.nvidia", pre: 40 },
    { at: tN - 10, m: "usecases.nvidia", pre: 10 },
    { at: tH - 10, m: "usecases.tencent", pre: 10 },
    { at: tS - 10, m: "usecases.statseeker", pre: 10 },
    { at: tC - 10, m: "usecases.bytedance", pre: 10 },
  ];
  const cards = [
    { at: tN, logo: "logos/nvidia.svg", k: "NVIDIA #23 · NeMo Agent Toolkit", t: <>ETH, guessed: <s>about $3,500</s>. Through Telegraph: <b>$1,659</b>.</>, s: "Nemotron on NVIDIA NIM, four business tasks, $0.08" },
    { at: tH, logo: "logos/hunyuan.svg", k: "TENCENT #30 #31 #33 · case investigator", t: <><b>9 of 12</b> right with Telegraph, 4 without.</>, s: "12 example cases on real transactions and CVEs" },
    { at: tS, logo: "logos/statseeker.png", k: "STATSEEKER #39 to #44 · network intelligence", t: <><b>91.7%</b> of root causes found, rules 83.3%.</>, s: "Nemotron investigator · the network is simulated" },
    { at: tC, logo: "logos/bytedance.svg", k: "BYTEDANCE #04 · checked ad campaigns", t: <>Seed plans, Seedream renders, <b>every number checked.</b></>, s: "an image with an invented balance was refused" },
  ];
  return (
    <Fill bg={C.paper} color={C.paperInk}>
      <GridBg color="rgba(28,26,22,0.05)" />
      <div style={{ position: "absolute", left: 110, top: 80 }}><In at={0}><Kicker color="rgba(28,26,22,0.55)" dot={C.goldOnPaper}>Season II commercial use cases, as numbered by Telegraph</Kicker></In></div>
      <div style={{ position: "absolute", left: 110, top: 120, display: "flex", alignItems: "baseline", gap: 22, opacity: easeIn(f, rel("fifteen") - 6) }}>
        <div style={{ fontSize: 150, letterSpacing: "-0.06em", lineHeight: 1 }}><Count to={15} at={rel("fifteen") - 4} dur={24} /></div>
        <div style={{ fontSize: 50, letterSpacing: "-0.04em" }}>sponsor <Ser color={C.goldOnPaper}>use cases,</Ser> built.</div>
      </div>
      {cards.map((c, i) => (
        <Card key={i} at={c.at - 4} left={110} top={330 + i * 160} width={800} light style={{ padding: "16px 22px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <Logo src={c.logo} h={c.logo.endsWith(".png") ? 22 : 30} />
            <div style={{ fontFamily: mono, fontSize: 13, letterSpacing: "0.1em", color: C.paperDim }}>{c.k}</div>
          </div>
          <div style={{ marginTop: 8, fontSize: 30, letterSpacing: "-0.025em" }}>{c.t}</div>
          <div style={{ marginTop: 4, fontSize: 17, color: C.paperDim }}>{c.s}</div>
        </Card>
      ))}
      {cuts.map((c, i) => {
        const end = i + 1 < cuts.length ? cuts[i + 1].at : undefined;
        return (
          <Sequence key={i} from={c.at} durationInFrames={end ? end - c.at : undefined} layout="none">
            <Browser name="usecases" url="truvian.xyz/#usecases" width={860} left={960} top={330} light startFrom={Math.max(0, markOf("usecases", c.m) - c.pre)} enter={i === 0 ? 0 : -40}
              cams={[{ f: 0, rect: { x: 120, y: 130, w: 980, h: 520 }, z: 1.65 }]} />
          </Sequence>
        );
      })}
      <div style={{ position: "absolute", left: 960, top: 860, width: 860, display: "flex", gap: 30, alignItems: "center", flexWrap: "wrap", opacity: easeIn(f, tC + 10) }}>
        {["nvidia.svg", "hunyuan.svg", "bytedance.svg", "statseeker.png", "ethereum.svg", "virtuals.svg", "monad.svg"].map((l) => <Logo key={l} src={`logos/${l}`} h={l.endsWith(".png") ? 20 : 30} />)}
        <div style={{ background: C.paperInk, padding: "6px 10px", borderRadius: 4 }}><Logo src="logos/p2p.svg" h={16} /></div>
      </div>
    </Fill>
  );
};
