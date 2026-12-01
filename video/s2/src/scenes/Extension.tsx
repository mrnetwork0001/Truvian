import React from "react";
import { useCurrentFrame } from "remotion";
import X from "../../data/extension.json";
import { Flap, K, Line, Meta, Panel, Plates, Row, Shot, ease, springAt } from "../ui/v2";
import { day, short, utc, useCue } from "./common";
import { Dot } from "./Open";

const usd = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : `$${(v / 1e6).toFixed(2)}M`);

/** The 48-hour extension: all 15 missions, P2P.org's validators, nine tokenised funds, ERC-8004 agent 11510. */
export const Extension: React.FC = () => {
  const { rel } = useCue("extension");
  const f = useCurrentFrame();
  const s2 = rel("All") - 6, s3 = rel("P2P.org's") - 6, s4 = rel("Nine") - 6, s5 = rel("And") - 6;
  const p = X.p2p;
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <Line text="In the final days, we went further." at={rel("In")} every={5} mode="dark" y={470} />
      </Shot>
      <Shot from={s2} to={s3} mode="light">
        <Line text="All 15 Telegraph missions, built." at={rel("All")} every={5} mode="light" y={120} size={52} />
        <div style={{ position: "absolute", left: 210, top: 250, width: 1500, display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 18 }}>
          {X.missions.map((m, i) => {
            const at = rel("fifteen") + i * 2;
            const sp = springAt(f, at, 16, 170);
            const on = f >= at + 6;
            return (
              <div key={m} style={{ height: 150, borderRadius: 16, background: on ? K.inkDark : "#ffffff", color: on ? K.ink : K.inkDark, boxShadow: "0 0 0 1px #e3e0d8", padding: "18px 20px", opacity: Math.min(1, sp * 1.4), transform: `scale(${0.85 + 0.15 * sp})` }}>
                <Meta mode={on ? "dark" : "light"}>M{String(i + 1).padStart(2, "0")}</Meta>
                <div style={{ fontSize: 24, marginTop: 10, lineHeight: 1.2, letterSpacing: "-0.01em" }}>{m}</div>
              </div>
            );
          })}
        </div>
      </Shot>
      <Shot from={s3} to={s4} mode="dark">
        <Line text="P2P.org's validators, reconciled to the gwei." at={rel("P2P.org's")} every={5} mode="dark" y={130} size={52} />
        <Panel mode="dark" x={460} y={270} w={1000} at={s3 + 4} title={`P2P.org · ${p.validators} Lido validators`} meta={`${p.window.epochs} epochs · ${day(p.window.from)} to ${day(p.window.to)}`} icon={<Dot c={K.ink} />}>
          <Row mode="dark" at={s3 + 14} done={s3 + 24} state="ok" label="Missed attestations" value={`${p.missed} of ${p.duties.toLocaleString("en-US")}`} strong />
          <Row mode="dark" at={s3 + 22} done={s3 + 32} state="ok" label="Rewards, of ideal" value={`${(p.effectiveness * 100).toFixed(3)}% (network ${(p.baselineEffectiveness * 100).toFixed(3)}%)`} strong />
          <Row mode="dark" at={rel("reconciled") - 4} done={rel("gwei.")} state="ok" label="Balances reconciled to the gwei" value={`${p.reconciled} of ${p.reconciled}`} strong />
        </Panel>
        <div style={{ position: "absolute", left: 0, right: 0, top: 640, textAlign: "center", opacity: ease(f, s3 + 30) }}><Meta mode="dark">found on chain in Lido's registry · read from the beacon chain</Meta></div>
      </Shot>
      <Shot from={s4} to={s5} mode="light">
        <Line text="Nine tokenised funds, marked at one block." at={rel("Nine")} every={5} mode="light" y={120} size={52} />
        <div style={{ position: "absolute", left: 360, top: 240, width: 1200 }}>
          {X.tokenised.memos.map((m, i) => {
            const at = rel("tokenised") + i * 3;
            const pp = ease(f, at, 10);
            const exit = m.decision === "REDEEM_OR_EXIT";
            return (
              <div key={m.symbol} style={{ display: "flex", alignItems: "center", padding: "11px 0", borderTop: "1px solid #e3e0d8", opacity: pp, transform: `translateY(${(1 - pp) * 8}px)` }}>
                <span style={{ fontFamily: "monospace", fontSize: 24, width: 160, color: K.inkDark }}>{m.symbol}</span>
                <span style={{ flex: 1, fontSize: 24, color: K.inkDark }}>{m.markUsd ? usd(m.markUsd) : "no mark: price off chain"}</span>
                <span style={{ fontFamily: "monospace", fontSize: 17, color: exit ? K.red : K.grayDark }}>{m.decision.replace(/_/g, " ").toLowerCase()}</span>
              </div>
            );
          })}
          <div style={{ marginTop: 14, opacity: ease(f, rel("block.")) }}><Meta mode="light">every read at finalized block {Number(X.tokenised.block).toLocaleString("en-US")} · one signed memo per fund</Meta></div>
        </div>
      </Shot>
      <Shot from={s5} mode="dark">
        <Plates x={960} y={330} w={80} mode="dark" gap={14} at={s5 - 4} />
        <Line text="Truvian is ERC-8004 agent" at={rel("And")} every={4} mode="dark" y={470} size={56} />
        <Flap value="11510" at={rel("11510.") - 8} mode="dark" size={120} x="center" y={580} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 800, textAlign: "center", opacity: ease(f, rel("11510.") + 10) }}>
          <Meta mode="dark">{X.erc8004.network} · tx {short(X.erc8004.tx)} · {day(X.erc8004.timestampISO)} {utc(X.erc8004.timestampISO)} · truvian.xyz/agent-registration.json</Meta>
        </div>
      </Shot>
    </>
  );
};
