import { loadFont as loadSans } from "@remotion/google-fonts/InterTight";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";
import { loadFont as loadSerif } from "@remotion/google-fonts/InstrumentSerif";

/** Truvian's three families, as on truvian.xyz: Inter Tight, Instrument Serif italic, JetBrains Mono. */
export const sans = loadSans("normal", { weights: ["300", "400", "500", "600", "700"], subsets: ["latin"] }).fontFamily;
export const display = sans;
export const mono = loadMono("normal", { weights: ["400", "500", "600"], subsets: ["latin"] }).fontFamily;
export const serif = loadSerif("italic", { weights: ["400"], subsets: ["latin"] }).fontFamily;

/** Truvian's palette, from src/shield/public/tokens.css. */
export const C = {
  bg: "#0d0c0a",
  ink2: "#13120f",
  ink3: "#1a1814",
  rule: "#2b2822",
  bone: "#ece5d6",
  boneDim: "#b2ab9c",
  boneFaint: "#8d8678",
  paper: "#efe9dc",
  paper2: "#e6dfcf",
  paperRule: "#cfc6b2",
  paperInk: "#1c1a16",
  paperDim: "#5b5548",
  gold: "#caa53d",
  goldSoft: "#e3c46f",
  goldOnPaper: "#7d5f12",
  onGold: "#17140c",
  ok: "#7fae73",
  review: "#d9a441",
  reject: "#d0645a",
  okPaper: "#2f5f2b",
  rejectPaper: "#8b2219",
};

export type Tone = "dark" | "light" | "brand";
export const TONE: Record<Tone, { bg: string; ink: string; muted: string; line: string; pill: string; accent: string }> = {
  dark: { bg: C.bg, ink: C.bone, muted: "rgba(236,229,214,0.58)", line: "rgba(236,229,214,0.14)", pill: "rgba(13,12,10,0.66)", accent: C.goldSoft },
  light: { bg: C.paper, ink: C.paperInk, muted: "rgba(28,26,22,0.55)", line: "rgba(28,26,22,0.14)", pill: "rgba(239,233,220,0.86)", accent: C.goldOnPaper },
  brand: { bg: C.gold, ink: C.onGold, muted: "rgba(23,20,12,0.66)", line: "rgba(23,20,12,0.22)", pill: "rgba(239,233,220,0.55)", accent: C.onGold },
};

export const SCENE_TONE: Record<string, Tone> = {
  open: "dark", problem: "light", telegraph: "dark", turn: "brand", how: "light", desks: "dark", agents: "light",
  tracks: "dark", usecases: "light", extension: "dark", proof: "dark", unique: "brand", next: "light", close: "dark",
};
