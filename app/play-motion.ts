"use client";

import { useEffect, useState } from "react";
import { linePoint, movingLine, type Frame, type Spot } from "@/lib/play-diagram";

export const GLIDE_MS = 900; // a frame's move takes 0.9 s (▶ Play steps every 1.5 s)

// Stepping forward from `prev` to `frame`: `t` runs 0 → 1 over 0.9 s; `shown` is where each player is at that moment,
// along the line that moved them (curved or straight), or straight for anyone moved by hand. Without `prev`: at rest.
// Shared by the diagram (PlayCourt) and the 3D court (PlayCourt3D).
export function useFrameMotion(frame: Frame, prev: Frame | null) {
  const [anim, setAnim] = useState<{ frame: Frame; t: number }>({ frame, t: 1 });
  const t = anim.frame === frame ? anim.t : prev ? 0 : 1;
  useEffect(() => {
    if (!prev) return;
    let raf = 0;
    let start: number | null = null;
    const step = (now: number) => {
      start ??= now;
      const k = Math.min(1, (now - start) / GLIDE_MS);
      setAnim({ frame, t: k });
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [frame, prev]);
  const ease = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  const from = (s: Spot) => prev?.spots.find((p) => p.id === s.id) ?? null;
  const shown = (s: Spot): Spot => {
    const was = from(s);
    if (!prev || !was || t >= 1) return s;
    const l = movingLine(prev, s.id);
    if (l && Math.hypot(l.x - s.x, l.y - s.y) < 1) return { ...s, ...linePoint(was, l, ease) };
    return { ...s, x: was.x + (s.x - was.x) * ease, y: was.y + (s.y - was.y) * ease };
  };
  return { t, ease, shown, from };
}
