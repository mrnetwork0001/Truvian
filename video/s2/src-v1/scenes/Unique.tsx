import React from "react";
import { Sequence } from "remotion";
import { C, sans } from "../theme";
import { Browser, markOf } from "../ui/Footage";
import { Words } from "../ui/Words";
import { Fill, In, Kicker, useCue } from "./common";

/** Full-bleed gold: what makes Truvian different, ending on a real "Verify signature". */
export const Unique: React.FC = () => {
  const { rel } = useCue("unique");
  const tVer = rel("verify");
  const lines = [
    { at: rel("The") - 4, t: "The chain checks every answer.", a: "answer." },
    { at: rel("A") - 4, t: "A missing answer never clears anything.", a: "anything." },
    { at: rel("Every") - 4, t: "Every memo is signed. Anyone can verify it.", a: "verify" },
  ];
  return (
    <Fill bg={C.gold} color={C.onGold}>
      <div style={{ position: "absolute", left: 110, top: 110 }}><In at={0}><Kicker color="rgba(23,20,12,0.7)" dot={C.onGold}>What makes Truvian different</Kicker></In></div>
      <div style={{ position: "absolute", left: 110, top: 190, width: 900, fontFamily: sans, fontSize: 70, letterSpacing: "-0.045em", lineHeight: 1.05 }}>
        {lines.map((l, i) => (
          <div key={i} style={{ marginBottom: 46 }}><Words text={l.t} at={l.at} every={3} accent={{ [l.a]: "#3a2c06" }} /></div>
        ))}
      </div>
      <Sequence from={rel("Every") - 20} layout="none">
        <Browser name="memo" url="truvian.xyz/preflight?m=Py5ehwTL" width={760} left={1060} top={300} light startFrom={Math.max(0, markOf("memo", "memo.valid") - (tVer - (rel("Every") - 20)) - 6)}
          cams={[{ f: 0, rect: { x: 160, y: 430, w: 1000, h: 220 }, z: 1.6 }]} />
      </Sequence>
    </Fill>
  );
};
