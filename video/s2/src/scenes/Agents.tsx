import React from "react";
import { useCurrentFrame } from "remotion";
import memos from "../../data/memos.json";
import { Browser } from "../ui/Footage";
import { K, Line, Meta, Panel, Pill, Row, Shot, StampPress, Tile, ease, springAt } from "../ui/v2";
import { day, evm, short, utc, useCue } from "./common";
import { Settle } from "./kit";

const M = memos as any;
const inv = M["cez-LgYY"].memo, acp = evm("acp83058"), mon = evm("monad_diligence");
const BRIEF = "…sign a 12-month payment-processing contract with Stripe, Inc. and pay a $40,000 onboarding fee.";

/** Businesses ask in plain words (Hunyuan), agents hire and pay (Virtuals, Monad), a false delivery is rejected (Base). */
export const Agents: React.FC = () => {
  const { rel } = useCue("agents");
  const f = useCurrentFrame();
  const s2 = rel("Agents") - 8, s3 = rel("On", 1) - 8;
  const typed = Math.max(0, Math.min(BRIEF.length, Math.floor((f - (rel("ask") - 4)) * 1.6)));
  return (
    <>
      <Shot from={0} to={s2} mode="light">
        <Line text="Businesses ask in plain words." at={rel("Businesses")} every={5} mode="light" y={140} size={52} />
        <Panel mode="light" x={460} y={270} w={1000} at={4} title="Decision investigation" meta={`tencent/hy4 · ${day(inv.createdAt)}`} icon={<Tile src="logos/hunyuan.svg" size={40} mode="light" />}>
          <div style={{ padding: "18px 0 8px", fontSize: 26, lineHeight: 1.4, color: K.inkDark, minHeight: 80 }}>{BRIEF.slice(0, typed)}<span style={{ opacity: f % 30 < 15 && typed < BRIEF.length ? 1 : 0 }}>|</span></div>
          <Row mode="light" at={rel("writes") - 6} done={rel("case.")} state="warn" label="Registry names Stripe Global Holdings Inc." value={inv.recommendation} />
        </Panel>
        <div style={{ position: "absolute", left: 0, right: 0, top: 650, textAlign: "center", fontSize: 46, letterSpacing: "-0.02em", opacity: ease(f, rel("case.") - 2), color: K.inkDark }}>“Do not sign yet.”</div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 720, textAlign: "center", opacity: ease(f, rel("case.") + 4) }}><Meta mode="light">written by Tencent Hunyuan · decided by fixed rules · memo {M["cez-LgYY"].id}</Meta></div>
      </Shot>
      <Shot from={s2} to={s3} mode="dark">
        <Line text="Agents hire Truvian, and pay on Monad." at={rel("Agents")} every={5} mode="dark" y={200} size={52} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 360, display: "flex", justifyContent: "center", gap: 40, alignItems: "center" }}>
          {[["logos/virtuals.svg", rel("Virtuals")], ["logos/monad.svg", rel("Monad.")]].map(([l, a]) => {
            const p = springAt(f, (a as number) - 6, 14, 150);
            return <div key={l as string} style={{ opacity: Math.min(1, p * 1.4), transform: `scale(${0.6 + 0.4 * p})` }}><Tile src={l as string} size={150} mode="dark" /></div>;
          })}
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 580, display: "flex", justifyContent: "center", gap: 14, opacity: ease(f, rel("pay") - 2) }}>
          <Pill mode="dark" gold>$0.10 USDC</Pill><Pill mode="dark">due diligence</Pill><Pill mode="dark">{short(mon.hash)}</Pill>
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 650, textAlign: "center", opacity: ease(f, rel("pay") + 6) }}><Meta mode="dark">Monad testnet · {day(mon.timestampISO)} {utc(mon.timestampISO)} · Telegraph cost $0.03</Meta></div>
      </Shot>
      <Shot from={s3} mode="light">
        <Line text="A false delivery, rejected on Base." at={rel("On", 1)} every={5} mode="light" y={90} size={48} />
        <Settle at={s3}>
          <Browser name="scan_refund" url={`basescan.org/tx/${short(acp.hash, 10, 6)}`} width={900} left={140} top={210} light startFrom={60} cams={[{ f: 0, rect: { x: 40, y: 150, w: 1000, h: 560 }, z: 1.4 }]} />
        </Settle>
        <Panel mode="light" x={1090} y={250} w={690} at={s3 + 6} title="ACP job 83058" meta="Base mainnet" icon={<Tile src="logos/base.png" size={36} mode="light" />}>
          <Row mode="light" at={s3 + 16} done={rel("rejected") - 4} state="no" label="Delivery: Garantex “not sanctioned”" strong />
          <Row mode="light" at={rel("refunded") - 6} done={rel("buyer.")} state="ok" label="Buyer refunded" value={`${acp.transfers[0].amount} USDC`} />
          <div style={{ paddingTop: 8 }}><Meta mode="light">block {acp.blockNumber.toLocaleString("en-US")} · {day(acp.timestampISO)} {utc(acp.timestampISO)}</Meta></div>
        </Panel>
        <StampPress at={rel("rejected") + 2} text="REJECTED" color={K.red} x={1435} y={680} size={44} rot={-6} />
      </Shot>
    </>
  );
};
