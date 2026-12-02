import React from "react";
import { Img, staticFile, useCurrentFrame } from "remotion";
import X from "../../data/extension.json";
import { Flap, K, Line, Meta, Panel, Plates, Row, Shot, ease, springAt } from "../ui/v2";
import { day, short, utc, useCue } from "./common";
import { Dot } from "./Open";

/** The 48-hour extension: all 15 missions, P2P.org's validators, the three agent platforms, ERC-8004 agent 11510. */
export const Extension: React.FC = () => {
  const { rel } = useCue("extension");
  const f = useCurrentFrame();
  // "and" is spoken twice ("ADP and Animoca", "And Truvian"): the shot changes on the second.
  const s2 = rel("All") - 6, s3 = rel("P2P.org's") - 6, s4 = rel("Its") - 6, s5 = rel("And", 1) - 6;
  const cardAt = [rel("Coze,"), rel("Tencent's"), rel("Animoca")];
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
        <Line text="Live inside three agent platforms." at={rel("Its")} every={5} mode="light" y={120} size={52} />
        <div style={{ position: "absolute", left: 160, top: 300, width: 1600, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 28 }}>
          {X.platforms.map((pl, i) => {
            const at = cardAt[i] - 4;
            const sp = springAt(f, at, 16, 170);
            const wide = pl.logo.includes("tencent");
            return (
              <div key={pl.name} style={{ height: 370, borderRadius: 18, background: "#ffffff", boxShadow: "0 0 0 1px #e3e0d8", padding: "34px 34px", opacity: Math.min(1, sp * 1.4), transform: `translateY(${(1 - sp) * 18}px)` }}>
                <div style={{ height: 74, display: "flex", alignItems: "center", gap: 18 }}>
                  <Img src={staticFile(pl.logo)} style={wide ? { height: 40 } : { height: 70, width: 70, borderRadius: 16 }} />
                  {!wide && <span style={{ fontSize: 34, color: K.inkDark, letterSpacing: "-0.02em" }}>{pl.name}</span>}
                </div>
                <div style={{ marginTop: 10 }}><Meta mode="light">{pl.by} · published {day(pl.at + "T12:00:00Z")}</Meta></div>
                <div style={{ fontSize: 27, marginTop: 34, color: K.inkDark, lineHeight: 1.25 }}>{pl.what}</div>
                <div style={{ fontSize: 23, marginTop: 22, color: K.grayDark, lineHeight: 1.35, opacity: ease(f, at + 10) }}>{pl.result}</div>
              </div>
            );
          })}
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 700, textAlign: "center", opacity: ease(f, rel("Minds.")) }}><Meta mode="light">one live route · every answer bought from Telegraph with a receipt and a public signal</Meta></div>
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
