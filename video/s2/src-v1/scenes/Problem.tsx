import React from "react";
import { C, mono, sans } from "../theme";
import { Words } from "../ui/Words";
import memos from "../../data/memos.json";
import { Card, Fill, GridBg, Stamp, useCue } from "./common";

const M = memos as any;
const squid = M["FKLfi2qT"].memo, gx = M["Py5ehwTL"].memo, usdc = M["4SpzhW8i"].memo;

/** Light: what agents act on today, three real cases Shield caught. */
export const Problem: React.FC = () => {
  const { f, rel } = useCue("problem");
  const cards = [
    { at: rel("model") - 2, k: "A MODEL'S GUESS · NOV 26", t: "USDC supply, 11.6 billion short", s: "gemini-3.1-pro-preview vs Ethereum totalSupply()", st: "CONTRADICTED", c: C.rejectPaper },
    { at: rel("rug") - 4, k: "A MINER'S ANSWER · NOV 20", t: "SQUID on BSC, rated “Secure”", s: "The 2021 rug pull. Total supply conflicts with the chain.", st: squid.decision, c: C.goldOnPaper },
    { at: rel("sanctioned") - 4, k: "A PAYMENT · NOV 25", t: "Garantex Europe OU, about to be paid", s: "US OFAC SDN match · registry not active", st: gx.decision, c: C.rejectPaper },
  ];
  void usdc;
  return (
    <Fill bg={C.paper} color={C.paperInk}>
      <GridBg color="rgba(28,26,22,0.05)" />
      <div style={{ position: "absolute", left: 120, top: 110, width: 1680, fontFamily: sans, fontSize: 84, letterSpacing: "-0.045em", lineHeight: 1.02 }}>
        <Words text="Agents now pay, sign and trade on their own." at={rel("Agents") - 4} every={4} accent={{ "own.": C.goldOnPaper }} />
      </div>
      {cards.map((c, i) => (
        <Card key={i} at={c.at} left={120 + i * 570} top={360} width={520} light accent={c.c} style={{ height: 300 }}>
          <div style={{ fontFamily: mono, fontSize: 15, letterSpacing: "0.12em", color: "rgba(28,26,22,0.55)" }}>{c.k}</div>
          <div style={{ marginTop: 14, fontSize: 36, letterSpacing: "-0.03em", lineHeight: 1.12 }}>{c.t}</div>
          <div style={{ marginTop: 12, fontSize: 20, color: C.paperDim, lineHeight: 1.4 }}>{c.s}</div>
          <div style={{ position: "absolute", left: 26, bottom: 24 }}><Stamp at={c.at + 14} text={c.st} color={c.c} size={24} rot={-4} /></div>
        </Card>
      ))}
      <div style={{ position: "absolute", left: 120, top: 760, width: 1680, fontFamily: sans, fontSize: 68, letterSpacing: "-0.04em", lineHeight: 1.05 }}>
        <Words text="Nothing checks the fact before the money moves." at={rel("Nothing") - 4} every={4} accent={{ "moves.": C.rejectPaper }} />
      </div>
      <div style={{ position: "absolute", left: 120, bottom: 70, fontFamily: mono, fontSize: 15, letterSpacing: "0.08em", color: "rgba(28,26,22,0.45)", opacity: f > rel("rug") ? 1 : 0 }}>
        Real cases from Truvian's signed memos: 4SpzhW8i · FKLfi2qT · Py5ehwTL. Shield caught each one.
      </div>
    </Fill>
  );
};
