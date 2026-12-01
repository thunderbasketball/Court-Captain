"use client";

import { useEffect, useRef } from "react";

type Team = { key: string; label: string };

// Phones and computers: a person with more than one role in this organization (Owner, Director, Coach, each team they're on) swipes
// left (next) or right (previous) anywhere on the page (phones); the banner names the role they're on and its arrows do the same. Swipes that start in something that scrolls sideways
// (the role chips, the Grid, wide tables), a text box or a drag handle are left alone. Each move goes through /switch,
// which checks on the server that the person holds that role.
export default function TeamSwipe({ teams, current }: { teams: Team[]; current: string }) {
  const at = teams.findIndex((t) => t.key === current);
  const going = useRef(false);
  const go = (step: number) => {
    if (going.current || at < 0) return;
    going.current = true;
    const t = teams[(at + step + teams.length) % teams.length];
    // A full load through /switch (a route, not a page), so it sets the remembered role the way a chip tap does.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/switch?to=${encodeURIComponent(t.key)}`);
  };
  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });

  useEffect(() => {
    let start: { x: number; y: number; t: number } | null = null;
    const scrollsSideways = (el: Element | null): boolean => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        if (e.matches("input, textarea, select, [contenteditable], [data-no-swipe], [draggable='true']")) return true;
        const ox = getComputedStyle(e).overflowX;
        if ((ox === "auto" || ox === "scroll") && e.scrollWidth > e.clientWidth + 2) return true;
      }
      return false;
    };
    const down = (e: TouchEvent) => {
      start = e.touches.length === 1 && !scrollsSideways(e.target as Element) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
    };
    const up = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.changedTouches[0].clientX - start.x;
      const dy = e.changedTouches[0].clientY - start.y;
      const quick = Date.now() - start.t < 700;
      start = null;
      if (quick && Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) goRef.current(dx < 0 ? 1 : -1);
    };
    document.addEventListener("touchstart", down, { passive: true });
    document.addEventListener("touchend", up, { passive: true });
    return () => {
      document.removeEventListener("touchstart", down);
      document.removeEventListener("touchend", up);
    };
  }, []);

  if (at < 0 || teams.length < 2) return null;
  const arrow = "flex size-8 shrink-0 items-center justify-center rounded-full text-lg leading-none hover:bg-white/20 active:bg-white/30";
  return (
    <div className="bg-scenic-navy text-white dark:bg-zinc-800">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-2 py-1">
        <button type="button" className={arrow} onClick={() => go(-1)} aria-label="Previous team">
          ‹
        </button>
        <p className="min-w-0 text-center text-xs">
          <span className="block truncate font-semibold">{teams[at].label}</span>
          <span className="block opacity-80">
            <span className="sm:hidden">Swipe ← → for your other roles</span>
            <span className="hidden sm:inline">‹ › for your other roles</span> · {at + 1} of {teams.length}
          </span>
        </p>
        <button type="button" className={arrow} onClick={() => go(1)} aria-label="Next team">
          ›
        </button>
      </div>
    </div>
  );
}
