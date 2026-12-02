"use client";

import { useEffect, useRef, useState } from "react";

type Chip = { key: string; label: string; thunder: boolean };

// The role chips beside the person's name (AppHeader): one per role or team in this organization, as tabs. When they
// don't all fit, ‹ › at the ends slide the row (no hidden scroll bar to find), and the one you're on is scrolled into
// view. `phoneBanner`: on a phone the swipe banner (app/TeamSwipe.tsx) stands in for them, so they're hidden there.
export default function RoleChips({ chips, current, phoneBanner }: { chips: Chip[]; current: string | null; phoneBanner: boolean }) {
  const row = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const measure = () => setEdge({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
    el.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", measure);
      ro.disconnect();
    };
  }, []);

  const slide = (dir: number) => row.current?.scrollBy({ left: dir * Math.max(160, row.current.clientWidth * 0.7), behavior: "smooth" });
  const arrow =
    "flex size-6 shrink-0 items-center justify-center rounded-full text-base leading-none text-zinc-600 ring-1 ring-zinc-950/10 ring-inset hover:bg-zinc-100 dark:text-zinc-300 dark:ring-white/15 dark:hover:bg-white/10";
  return (
    <nav aria-label="Switch role" className={`min-w-0 items-center gap-1 ${phoneBanner ? "hidden sm:flex" : "flex"}`}>
      {edge.left && (
        <button type="button" className={arrow} onClick={() => slide(-1)} aria-label="Earlier roles">
          ‹
        </button>
      )}
      <div ref={row} className="flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {chips.map((c) => {
          const on = c.key === current;
          return (
            <a
              key={c.key}
              href={`/switch?to=${encodeURIComponent(c.key)}`}
              aria-current={on ? "true" : undefined}
              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ring-1 ring-inset transition-colors ${
                on
                  ? c.thunder
                    ? "bg-thunder-orange text-white ring-thunder-orange"
                    : "bg-scenic-navy text-white ring-scenic-navy dark:bg-white dark:text-scenic-navy dark:ring-white"
                  : "bg-white text-zinc-600 ring-zinc-950/10 hover:text-zinc-900 dark:bg-zinc-900 dark:text-zinc-300 dark:ring-white/15"
              }`}
            >
              {c.label}
            </a>
          );
        })}
      </div>
      {edge.right && (
        <button type="button" className={arrow} onClick={() => slide(1)} aria-label="More roles">
          ›
        </button>
      )}
    </nav>
  );
}
