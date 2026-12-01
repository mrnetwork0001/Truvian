import React from "react";
import { useCurrentFrame } from "remotion";
import { K, Line, Panel, Pill, Row, Shot, ease, springAt } from "../ui/v2";
import { useCue } from "./common";
import { Dot } from "./Open";

/** What agents act on today: three real cases Truvian caught (memos 4SpzhW8i, FKLfi2qT, Py5ehwTL). */
export const Problem: React.FC = () => {
  const { rel } = useCue("problem");
  const f = useCurrentFrame();
  const s2 = rel("A", 1) - 8, s3 = rel("A", 2) - 8, s4 = rel("Nothing") - 6;
  return (
    <>
      <Shot from={0} to={s2} mode="light">
        <Line text="Agents now pay, sign and trade on their own." at={rel("Agents")} every={5} mode="light" y={330} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 480, display: "flex", justifyContent: "center", gap: 22 }}>
          {[["pay", rel("pay,")], ["sign", rel("sign")], ["trade", rel("trade")]].map(([t, a]) => {
            const p = springAt(f, a as number, 14, 160);
            return <div key={t as string} style={{ opacity: Math.min(1, p * 1.4), transform: `scale(${0.6 + 0.4 * p})` }}><Pill mode="light" style={{ fontSize: 30, padding: "14px 30px" }}>{t}</Pill></div>;
          })}
        </div>
        <Line text="on what a model guesses." at={rel("on", 1)} every={5} mode="light" y={620} size={40} />
      </Shot>
      <Shot from={s2} to={s3} mode="dark">
        <Line text="A rug pull, rated secure." at={rel("A", 1)} every={6} mode="dark" y={190} />
        <Panel mode="dark" x={460} y={340} w={1000} at={s2 + 4} title="Security review · SQUID on BSC" meta="a Telegraph miner · Nov 20" icon={<Dot c={K.ink} />}>
          <Row mode="dark" at={s2 + 14} done={rel("secure.")} state="ok" label="Verdict" value="Secure" strong />
          <Row mode="dark" at={rel("secure.") + 6} done={rel("secure.") + 16} state="warn" label="Total supply conflicts with the chain" value="514 bps" />
        </Panel>
      </Shot>
      <Shot from={s3} to={s4} mode="light">
        <Line text="A sanctioned exchange, about to be paid." at={rel("A", 2)} every={5} mode="light" y={190} />
        <Panel mode="light" x={460} y={340} w={1000} at={s3 + 4} title="Payment · Solana" meta="Nov 25 · 11:14 UTC" icon={<Dot c={K.inkDark} />}>
          <Row mode="light" at={s3 + 12} done={s3 + 14} state="ok" label="Recipient" value="Garantex Europe OU" strong />
          <Row mode="light" at={s3 + 20} done={9999} state="wait" label="Sending 1 tUSD…" />
        </Panel>
      </Shot>
      <Shot from={s4} mode="dark">
        <Line text="Nothing checks the fact before the money moves." at={rel("Nothing")} every={5} mode="dark" y={470} />
      </Shot>
    </>
  );
};
