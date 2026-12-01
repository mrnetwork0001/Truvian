import React from "react";
import { AbsoluteFill, Audio, Freeze, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { T, scene, wordAt } from "./timing";
import { C } from "./theme";
import { Captions } from "./ui/Captions";
import { Grain } from "./ui/Grain";
import { clamp } from "./ui/motion";
import { Open } from "./scenes/Open";
import { Problem } from "./scenes/Problem";
import { Telegraph } from "./scenes/Telegraph";
import { Turn } from "./scenes/Turn";
import { How } from "./scenes/How";
import { Desks } from "./scenes/Desks";
import { Agents } from "./scenes/Agents";
import { Tracks } from "./scenes/Tracks";
import { UseCases } from "./scenes/UseCases";
import { Proof } from "./scenes/Proof";
import { Unique } from "./scenes/Unique";
import { Next } from "./scenes/Next";
import { Close } from "./scenes/Close";

const SCENES: Record<string, React.FC> = {
  open: Open, problem: Problem, telegraph: Telegraph, turn: Turn, how: How, desks: Desks, agents: Agents,
  tracks: Tracks, usecases: UseCases, proof: Proof, unique: Unique, next: Next, close: Close,
};
const OVERLAP = 12;

const SceneIn: React.FC<{ S: React.FC; first: boolean }> = ({ S, first }) => {
  const f = useCurrentFrame();
  if (first) return <S />;
  const p = interpolate(f, [0, OVERLAP], [0, 1], { ...clamp, easing: (t) => 1 - Math.pow(1 - t, 3) });
  const body = f < OVERLAP ? <Freeze frame={0}><S /></Freeze> : <Sequence from={OVERLAP} layout="none"><S /></Sequence>;
  return <AbsoluteFill style={{ opacity: p, transform: `scale(${1.04 - 0.04 * p})`, filter: p < 1 ? `blur(${(1 - p) * 12}px)` : undefined }}>{body}</AbsoluteFill>;
};

const LINES = T.scenes.flatMap((s) => s.lines.map((l) => [l.startFrame, l.words[l.words.length - 1].end] as const));
const DUCK: number[] = (() => {
  const v = new Array<number>(T.totalFrames + 1).fill(0);
  for (let f = 0; f <= T.totalFrames; f++) {
    let d = 0;
    for (const [a, b] of LINES) d = Math.max(d, interpolate(f, [a - 10, a, b, b + 14], [0, 1, 1, 0], clamp));
    v[f] = d;
  }
  return v;
})();
const musicVolume = (f: number) => {
  const end = T.totalFrames;
  const fadeIn = interpolate(f, [0, 20], [0, 1], clamp);
  const fadeOut = interpolate(f, [end - 50, end], [1, 0], clamp);
  return (0.62 - 0.42 * DUCK[Math.min(end, Math.max(0, f))]) * fadeIn * fadeOut;
};

interface Fx { file: string; at: number; vol: number; dur?: number }
function effects(): Fx[] {
  const sc = (id: string) => scene(id).from;
  const w = (id: string, word: string, n = 0) => wordAt(id, word, n);
  const fx: Fx[] = [
    { file: "tick", at: 6, vol: 0.28 }, { file: "tick", at: 36, vol: 0.28 },
    { file: "pop", at: w("open", "USDC's") - 4, vol: 0.35 },
    { file: "ping", at: w("open", "chain") - 2, vol: 0.4 },
    { file: "glitch", at: w("open", "Eleven") - 2, vol: 0.4 },
    { file: "stamp", at: w("open", "short.") + 2, vol: 0.55 },
    { file: "whoosh", at: sc("problem") - 8, vol: 0.3 },
    { file: "pop", at: w("problem", "rug") - 6, vol: 0.38 },
    { file: "pop", at: w("problem", "sanctioned") - 6, vol: 0.38 },
    { file: "denied", at: w("problem", "Nothing") - 2, vol: 0.35 },
    { file: "whoosh", at: sc("telegraph") - 8, vol: 0.3 },
    ...[0, 5, 10, 15, 20].map((d) => ({ file: "ping", at: w("telegraph", "network") + d, vol: 0.18 })),
    { file: "print", at: w("telegraph", "receipt.") - 6, vol: 0.35 },
    { file: "riser", at: sc("turn") - 70, vol: 0.4 },
    { file: "impact", at: w("turn", "Truvian") - 4, vol: 0.55 },
    { file: "whoosh", at: sc("how") - 8, vol: 0.3 },
    { file: "click", at: w("how", "reads") - 2, vol: 0.4 },
    { file: "coin", at: w("how", "buys") - 2, vol: 0.35 },
    { file: "click", at: w("how", "rules") - 2, vol: 0.4 },
    { file: "seal", at: w("how", "signs") - 2, vol: 0.55 },
    { file: "whoosh", at: sc("desks") - 8, vol: 0.3 },
    ...["Token", "listing", "holdings", "settlement"].map((x) => ({ file: "click", at: w("desks", x) + 2, vol: 0.32 })),
    { file: "denied", at: w("desks", "Sanctions") - 2, vol: 0.35 },
    { file: "stamp", at: w("desks", "Rejected,") - 2, vol: 0.6 },
    { file: "whoosh", at: sc("agents") - 8, vol: 0.3 },
    { file: "typing", at: w("agents", "Businesses") + 4, vol: 0.2 },
    { file: "coin", at: w("agents", "pay") + 2, vol: 0.35 },
    { file: "stamp", at: w("agents", "rejected") - 2, vol: 0.5 },
    { file: "swoosh_up", at: sc("tracks") - 8, vol: 0.3 },
    ...["answer,", "judge,", "use"].map((x) => ({ file: "pop", at: w("tracks", x) - 4, vol: 0.38 })),
    { file: "whoosh", at: sc("usecases") - 8, vol: 0.3 },
    ...["NeMo", "Hunyuan", "Statseeker.", "Checked"].map((x) => ({ file: "pop", at: w("usecases", x) - 4, vol: 0.32 })),
    { file: "swoosh_up", at: sc("proof") - 8, vol: 0.3 },
    ...["Base,", "Monad", "Solana."].map((x) => ({ file: "ping", at: w("proof", x) - 2, vol: 0.4 })),
    { file: "swoosh_up", at: sc("unique") - 8, vol: 0.35 },
    ...["chain", "missing", "Every"].map((x) => ({ file: "impact", at: w("unique", x) - 6, vol: 0.18 })),
    { file: "chime", at: w("unique", "verify") + 6, vol: 0.35 },
    { file: "whoosh", at: sc("next") - 8, vol: 0.3 },
    ...["Real", "Solana", "Memos", "API"].map((x) => ({ file: "tick", at: w("next", x) - 2, vol: 0.4 })),
    { file: "whoosh", at: sc("close") - 8, vol: 0.3 },
    { file: "seal", at: w("close", "Truvian.") - 4, vol: 0.5 },
    { file: "chime", at: w("close", "act.") + 4, vol: 0.4 },
  ];
  return fx.filter((x) => x.at >= 0 && x.at < T.totalFrames);
}

export const Film: React.FC = () => {
  const hideCaptions = (f: number) => {
    const s = T.scenes.find((x) => f >= x.from && f < x.from + x.durationInFrames);
    return !s || ["turn", "unique", "close", "problem"].includes(s.id);
  };
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {T.scenes.map((s, i) => {
        const S = SCENES[s.id];
        const from = i === 0 ? s.from : s.from - OVERLAP;
        const dur = s.durationInFrames + (i === 0 ? 0 : OVERLAP);
        return S ? (
          <Sequence key={s.id} from={from} durationInFrames={dur} name={s.id}>
            <SceneIn S={S} first={i === 0} />
          </Sequence>
        ) : null;
      })}
      <Grain opacity={0.055} />
      <Captions hidden={hideCaptions} />
      <Audio src={staticFile("audio/music.mp3")} volume={musicVolume} />
      {T.scenes.flatMap((s) => s.lines).map((l, i) => (
        <Sequence key={`vo${i}`} from={l.startFrame} durationInFrames={l.durationFrames} name={`vo ${l.text.slice(0, 18)}`}>
          <Audio src={staticFile(l.file)} volume={1} />
        </Sequence>
      ))}
      {effects().map((x, i) => (
        <Sequence key={`fx${i}`} from={x.at} durationInFrames={x.dur ?? 150} name={`fx ${x.file}`}>
          <Audio src={staticFile(`audio/sfx/${x.file}.mp3`)} volume={x.vol} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
