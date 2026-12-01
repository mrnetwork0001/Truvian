import React from "react";
import { useCurrentFrame } from "remotion";
import { ease } from "../ui/v2";

/** A screen that settles: pulls back from a slight 3D tilt, then floats (secondary motion on holds). */
export const Settle: React.FC<{ at?: number; children: React.ReactNode; rot?: number; style?: React.CSSProperties }> = ({ at = 0, children, rot = 10, style }) => {
  const f = useCurrentFrame();
  const p = ease(f, at, 34);
  const float = Math.sin((f - at) / 45) * 0.6;
  return (
    <div style={{ position: "absolute", inset: 0, perspective: 2600, ...style }}>
      <div style={{ position: "absolute", inset: 0, transform: `rotateY(${(1 - p) * -rot + float * 0.6}deg) rotateX(${(1 - p) * 6 + float * 0.3}deg) scale(${0.9 + 0.1 * p})`, transformOrigin: "50% 50%", opacity: Math.min(1, p * 2) }}>{children}</div>
    </div>
  );
};
