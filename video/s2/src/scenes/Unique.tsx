import React from "react";
import { Sequence, useCurrentFrame } from "remotion";
import memos from "../../data/memos.json";
import { Browser, markOf } from "../ui/Footage";
import { K, Line, Meta, Panel, Row, Shot, ease } from "../ui/v2";
import { useCue } from "./common";
import { Dot } from "./Open";
import { Settle } from "./kit";

const W = (memos as any)["4SpzhW8i"].memo;

/** What makes Truvian different, each rule shown on its own, ending on a real Verify signature. */
export const Unique: React.FC = () => {
  const { rel } = useCue("unique");
  const f = useCurrentFrame();
  const s2 = rel("The") - 6, s3 = rel("A") - 6, s4 = rel("Every", 1) - 6;
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <Line text="What makes Truvian different?" at={rel("What")} every={5} mode="dark" y={470} />
      </Shot>
      <Shot from={s2} to={s3} mode="light">
        <Line text="The chain checks every answer." at={rel("The")} every={5} mode="light" y={200} size={52} />
        <Panel mode="light" x={460} y={340} w={1000} at={s2 + 2} title="USDC total supply" meta="block 26,499,032" icon={<Dot c={K.inkDark} />}>
          <Row mode="light" at={s2 + 10} done={s2 + 12} state="ok" label="Telegraph answer (LiveCert)" value={Math.round(W.purchases[0].fields.total_supply).toLocaleString("en-US")} />
          <Row mode="light" at={s2 + 18} done={rel("answer.") - 2} state="ok" label="Chain read" value={Math.round(Number(W.chainReads[0].whole)).toLocaleString("en-US")} strong />
          <Row mode="light" at={rel("answer.")} done={rel("answer.") + 6} state="ok" label="Agree within tolerance" value="0.00 bps" strong />
        </Panel>
      </Shot>
      <Shot from={s3} to={s4} mode="dark">
        <Line text="A missing answer never clears anything." at={rel("A")} every={5} mode="dark" y={200} size={52} />
        <Panel mode="dark" x={460} y={340} w={1000} at={s3 + 2} title="Payer balance" meta="memo Py5ehwTL" icon={<Dot c={K.ink} />}>
          <Row mode="dark" at={s3 + 10} done={rel("never")} state="warn" label="Telegraph answer: no figure" value="not evidence" strong />
          <Row mode="dark" at={rel("clears") - 4} done={rel("anything.")} state="ok" label="Decided on the chain read instead" value="two RPCs" />
        </Panel>
      </Shot>
      <Shot from={s4} mode="light">
        <Line text="Every memo is signed. Anyone can verify it." at={rel("Every", 1)} every={4} mode="light" y={110} size={52} />
        <Settle at={s4}>
          <Sequence from={s4} layout="none">
            <Browser name="memo" url="truvian.xyz/preflight?m=Py5ehwTL" width={1100} left={410} top={220} light startFrom={Math.max(0, markOf("memo", "memo.valid") - (rel("verify") - s4) - 10)} cams={[{ f: 0, rect: { x: 140, y: 470, w: 1100, h: 200 }, z: 1.6 }]} />
          </Sequence>
        </Settle>
        <div style={{ position: "absolute", left: 0, right: 0, top: 940, textAlign: "center", opacity: ease(f, rel("verify") + 6) }}><Meta mode="light">“Verify signature” recomputes the sha256 and recovers the signer, in the browser</Meta></div>
      </Shot>
    </>
  );
};
