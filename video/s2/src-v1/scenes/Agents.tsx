import React from "react";
import { Sequence } from "remotion";
import { C, mono } from "../theme";
import { Browser } from "../ui/Footage";
import memos from "../../data/memos.json";
import { Card, Fill, GridBg, In, Kicker, Logo, Stamp, Ser, day, easeIn, evm, short, utc, useCue } from "./common";

const M = memos as any;
const inv = M["cez-LgYY"].memo, gate = M["rxbIw6al"], acp = evm("acp83058"), mon = evm("monad_diligence");
const quote = inv.case.text.split("\n")[0].split(". ")[1] + ".";

/** Light: three ways businesses and agents use Truvian, each with its real record. */
export const Agents: React.FC = () => {
  const { f, rel } = useCue("agents");
  const tBiz = rel("Businesses"), tAg = rel("Agents"), tBase = rel("On"), tRej = rel("rejected");
  return (
    <Fill bg={C.paper} color={C.paperInk}>
      <GridBg color="rgba(28,26,22,0.05)" />
      <div style={{ position: "absolute", left: 110, top: 80 }}><In at={0}><Kicker color="rgba(28,26,22,0.55)" dot={C.goldOnPaper}>For businesses and agents</Kicker></In></div>
      <Card at={tBiz - 4} left={110} top={150} width={560} light style={{ height: 380 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Logo src="logos/hunyuan.svg" h={40} />
          <div style={{ fontFamily: mono, fontSize: 14, letterSpacing: "0.12em", color: C.paperDim }}>DECISION INVESTIGATION · TENCENT HUNYUAN (HY4)</div>
        </div>
        <div style={{ marginTop: 18, fontSize: 21, color: C.paperDim, lineHeight: 1.35 }}>“…sign a 12-month payment-processing contract with Stripe, Inc. and pay a $40,000 onboarding fee.”</div>
        <div style={{ marginTop: 14, fontSize: 21, lineHeight: 1.4 }}>The registry answered with <b>Stripe Global Holdings Inc.</b>, so the rules held it for a person.</div>
        <div style={{ marginTop: 16, fontSize: 30, letterSpacing: "-0.02em", opacity: easeIn(f, rel("case.") - 4) }}><Ser color={C.goldOnPaper}>“{quote}”</Ser></div>
        <div style={{ position: "absolute", right: 24, bottom: 22, fontFamily: mono, fontSize: 13, color: C.paperDim }}>{day(inv.createdAt)} · memo {M["cez-LgYY"].id} · {inv.recommendation}</div>
      </Card>
      <Card at={tAg - 4} left={110} top={560} width={560} light style={{ height: 300 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <Logo src="logos/virtuals.svg" h={40} /><Logo src="logos/monad.svg" h={36} />
        </div>
        <div style={{ marginTop: 18, fontSize: 30, letterSpacing: "-0.03em", lineHeight: 1.15 }}>Hired on Virtuals ACP. <Ser color={C.goldOnPaper}>Paid on Monad.</Ser></div>
        <div style={{ marginTop: 14, fontFamily: mono, fontSize: 15, lineHeight: 1.7, color: C.paperDim, opacity: easeIn(f, rel("pay") - 2) }}>
          <div>due diligence · $0.10 USDC · Monad testnet</div>
          <div>{short(mon.hash)} · {day(mon.timestampISO)} {utc(mon.timestampISO)}</div>
          <div>Telegraph cost ${gate.memo?.cost?.telegraphUsd ?? 0.03} · margin $0.07</div>
        </div>
      </Card>
      <Sequence from={tBase - 16} layout="none">
        <Browser name="scan_refund" url={`basescan.org/tx/${short(acp.hash, 10, 6)}`} width={1050} left={760} top={150} light startFrom={60}
          cams={[{ f: 0, rect: { x: 40, y: 150, w: 1000, h: 560 }, z: 1.35 }]} />
      </Sequence>
      <div style={{ position: "absolute", left: 760, top: 800, width: 1050, display: "flex", alignItems: "center", gap: 30, opacity: easeIn(f, tBase) }}>
        <Logo src="logos/base.png" h={46} />
        <div style={{ fontSize: 24, lineHeight: 1.35 }}>
          <div>ACP job 83058, Base mainnet: the delivery called Garantex “not sanctioned”.</div>
          <div style={{ fontFamily: mono, fontSize: 15, color: C.paperDim, marginTop: 6 }}>block {acp.blockNumber.toLocaleString("en-US")} · {day(acp.timestampISO)} {utc(acp.timestampISO)} · {acp.transfers[0].amount} USDC back to the buyer</div>
        </div>
        <div style={{ marginLeft: "auto" }}><Stamp at={tRej} text="REJECTED" color={C.rejectPaper} size={34} rot={-5} /></div>
      </div>
    </Fill>
  );
};
