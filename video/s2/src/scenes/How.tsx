import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import memos from "../../data/memos.json";
import { clamp } from "../ui/motion";
import { K, Line, Meta, Panel, Pill, Plates, Row, Shot, ease } from "../ui/v2";
import { useCue } from "./common";
import { Dot } from "./Open";

const memo = (memos as any)["Py5ehwTL"];

/** Read, buy, rule, sign: the three plates of the mark, then the signature. */
export const How: React.FC = () => {
  const { rel } = useCue("how");
  const f = useCurrentFrame();
  const s2 = rel("Truvian") - 6;
  const tR = rel("reads"), tB = rel("buys"), tF = rel("rules"), tS = rel("signs");
  const gap = interpolate(f, [tS - 8, tS + 8], [70, 0], { ...clamp, easing: (x) => 1 - Math.pow(1 - x, 3) });
  const labels = [
    { at: tR, t: "Read the chain", m: "free" },
    { at: tB, t: "Buy only what it cannot say", m: "$0.01 a fact, with a receipt" },
    { at: tF, t: "Fixed rules decide", m: "a missing answer clears nothing" },
  ];
  return (
    <>
      <Shot from={0} to={s2} mode="light">
        <Line text="Before money moves," at={rel("Before")} every={6} mode="light" y={220} />
        <Panel mode="light" x={560} y={360} w={800} at={rel("token") - 10} title="Truvian checks first" icon={<Dot c={K.inkDark} />}>
          <Row mode="light" at={rel("token") - 4} done={rel("bought,")} state="ok" label="a token is bought" strong />
          <Row mode="light" at={rel("company") - 4} done={rel("paid,")} state="ok" label="a company is paid" strong />
          <Row mode="light" at={rel("agent's") - 4} done={rel("accepted,")} state="ok" label="an agent's work is accepted" strong />
        </Panel>
      </Shot>
      <Shot from={s2} mode="dark">
        <Plates x={700} y={620} w={200} mode="dark" gap={gap} at={s2 - 6} light={[f >= tR ? 1 : 0.3, f >= tB ? 1 : 0.3, f >= tF ? 1 : 0.3]} />
        {labels.map((l, i) => {
          const y = 640 - i * (26 + 70) - 10;
          const p = ease(f, l.at - 4, 12) * (1 - ease(f, tS - 4, 10));
          return (
            <div key={i} style={{ position: "absolute", left: 1010, top: y - 30, opacity: p, transform: `translateX(${(1 - p) * 20}px)` }}>
              <div style={{ fontSize: 40, letterSpacing: "-0.02em", color: i === 1 ? K.gold : K.ink }}>{l.t}</div>
              <Meta mode="dark">{l.m}</Meta>
            </div>
          );
        })}
        <div style={{ position: "absolute", left: 1010, top: 450, opacity: ease(f, tS + 6, 14) }}>
          <div style={{ fontSize: 48, letterSpacing: "-0.025em" }}>and signs the result.</div>
          <div style={{ marginTop: 18, display: "flex", gap: 12 }}>
            <Pill mode="dark">memo {memo.id}</Pill><Pill mode="dark">signer {memo.signer.slice(0, 6)}…{memo.signer.slice(-4)}</Pill>
          </div>
          <div style={{ marginTop: 12 }}><Meta mode="dark">sha256 {memo.sha256.slice(0, 32)}…</Meta></div>
        </div>
      </Shot>
    </>
  );
};
