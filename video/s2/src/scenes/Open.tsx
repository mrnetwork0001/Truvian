import React from "react";
import memos from "../../data/memos.json";
import { Flap, K, Line, Meta, Panel, Row, Shot, StampPress, ease } from "../ui/v2";
import { useCue } from "./common";
import { useCurrentFrame } from "remotion";

const W = (memos as any)["4SpzhW8i"].memo;
const CLAIM = Number(W.checks[0].claim.totalSupply);
const CHAIN = W.chainReads[0].whole as string;
const BLOCK = W.chainReads[0].at.replace("block ", "");
const fmt = (n: number) => n.toLocaleString("en-US");

/** Cold open: a frontier model's research against the chain (memo 4SpzhW8i, Nov 26, 11:19 UTC). */
export const Open: React.FC = () => {
  const { rel } = useCue("open");
  const f = useCurrentFrame();
  const s2 = rel("USDC's") - 12, s3 = rel("The") - 6;
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <div style={{ position: "absolute", left: 0, right: 0, top: 400, textAlign: "center", opacity: ease(f, rel("November") - 6) }}><Meta mode="dark">Nov 26, 2026 · 11:19 UTC</Meta></div>
        <Line text="An AI agent hands in research." at={rel("An")} every={6} mode="dark" y={460} />
      </Shot>
      <Shot from={s2} to={s3} mode="light">
        <Panel mode="light" x={460} y={300} w={1000} at={s2} title="Research" meta="gemini-3.1-pro-preview" icon={<Dot c={K.inkDark} />}>
          <Row mode="light" at={s2 + 10} done={s2 + 10} state="ok" label="Asked: USDC total supply on Ethereum" />
          <Row mode="light" at={rel("thirty-three") - 10} done={rel("billion.")} state="ok" label="Answer delivered" strong />
        </Panel>
        <Flap value={fmt(CLAIM)} at={rel("thirty-three") - 6} mode="light" size={74} x="center" y={600} stagger={2} />
      </Shot>
      <Shot from={s3} mode="dark">
        <Panel mode="dark" x={460} y={190} w={1000} at={s3} title="The chain" meta={`totalSupply() · block ${BLOCK}`} icon={<Dot c={K.ink} />}>
          <Row mode="dark" at={s3 + 8} done={rel("forty-four")} state="ok" label="Read on Ethereum, not bought" strong />
        </Panel>
        <Flap value={CHAIN.split(".")[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",")} at={rel("forty-four") - 6} mode="dark" size={74} x="center" y={400} stagger={2} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 540, textAlign: "center", opacity: ease(f, rel("Eleven") - 8) }}>
          <Meta mode="dark">the answer was {fmt(CLAIM)}</Meta>
        </div>
        <Line text="11.6 billion short." at={rel("Eleven")} times={[rel("Eleven"), rel("billion"), rel("short.")]} mode="dark" y={640} size={84} accent={{ "short.": K.red }} />
        <StampPress at={rel("short.") + 8} text="CONTRADICTED" color={K.red} x={960} y={870} size={40} rot={-4} />
      </Shot>
    </>
  );
};
export const Dot: React.FC<{ c: string; s?: number }> = ({ c, s = 14 }) => <span style={{ width: s, height: s, borderRadius: s, background: c, display: "inline-block" }} />;
