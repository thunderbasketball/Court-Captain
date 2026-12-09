"use client";

import { useEffect, useState } from "react";

// The banner's countdown to the first game (Eastern), ticking each second: days, hours, minutes, seconds.
export default function Countdown({ at }: { at: number }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  if (now === null || at <= now) return null;
  const s = Math.floor((at - now) / 1000);
  const parts = [
    [Math.floor(s / 86400), "days"],
    [Math.floor((s % 86400) / 3600), "hrs"],
    [Math.floor((s % 3600) / 60), "min"],
    [s % 60, "sec"],
  ] as const;
  return (
    <div className="mt-4 flex gap-2" aria-label="Time until the first game">
      {parts.map(([n, label]) => (
        <span
          key={label}
          className="max-w-16 min-w-0 flex-1 rounded-xl bg-black/25 px-2 py-1.5 text-center ring-1 ring-white/15 backdrop-blur"
        >
          <span className="block text-2xl leading-none font-black tabular-nums">
            {String(n).padStart(2, "0")}
          </span>
          <span className="text-[10px] font-semibold tracking-widest text-white/70 uppercase">
            {label}
          </span>
        </span>
      ))}
    </div>
  );
}
