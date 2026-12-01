import React from "react";
import { Sequence, useCurrentFrame } from "remotion";
import memos from "../../data/memos.json";
import { Browser, markOf } from "../ui/Footage";
import { K, Line, Panel, Row, Shot, StampPress, ease } from "../ui/v2";
import { useCue } from "./common";
import { Dot } from "./Open";
import { Settle } from "./kit";

const gx = memos as any;

/** The twelve desks (live switcher), then the Garantex payment, rejected (memo Py5ehwTL). */
export const Desks: React.FC = () => {
  const { rel } = useCue("desks");
  const f = useCurrentFrame();
  const s2 = rel("On", 1) - 8;
  const deskStart = Math.max(0, markOf("desks", "desks.preflight") - (rel("Token") - 6));
  return (
    <>
      <Shot from={0} to={s2} mode="light">
        <Line text="Twelve desks." at={rel("Twelve")} every={6} mode="light" y={90} size={52} />
        <Settle at={0}>
          <Browser name="desks" url="truvian.xyz" width={1360} left={280} top={200} light startFrom={deskStart} cams={[{ f: 0, rect: { x: 140, y: 140, w: 1320, h: 680 }, z: 1.12 }]} />
        </Settle>
      </Shot>
      <Shot from={s2} mode="dark">
        <Line text="Pay Garantex Europe OU?" at={rel("On", 1)} every={5} mode="dark" y={120} size={52} />
        <Panel mode="dark" x={420} y={250} w={1080} at={s2 + 4} title="Settlement · Solana devnet" meta="Nov 25 · 11:14 UTC" icon={<Dot c={K.ink} />} progress={Math.min(1, ease(f, s2 + 10, rel("Rejected,") - s2 - 10))}>
          <Row mode="dark" at={s2 + 18} done={s2 + 40} state="ok" label="Payer can cover the payment" value="chain read" />
          <Row mode="dark" at={rel("Sanctions") - 10} done={rel("match.")} state="no" label="Sanctions" value="US OFAC SDN match" strong />
          <Row mode="dark" at={rel("Registry") - 10} done={rel("inactive.")} state="no" label="Registry" value="not active · Estonia" strong />
          <Row mode="dark" at={rel("nothing") - 6} done={rel("sent.")} state="none" label="Payment not sent" value={`memo ${gx["Py5ehwTL"].id}`} />
        </Panel>
        <StampPress at={rel("Rejected,") + 2} text="REJECT" color={K.red} x={1260} y={760} size={56} rot={-7} />
      </Shot>
    </>
  );
};
