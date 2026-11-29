"use client";

// Keeps a page up to date without reloading: every `seconds` while the tab is showing (and right when it comes back), it
// asks the server for the page's fingerprint, and refreshes the page in place when it changed. Never in the middle of
// something: a finger or mouse held down, a drag, typing in a box, a question open, or a part of the page marked
// data-live-busy (a team picked, a change not saved); it tries again next time. The page
// passes the fingerprint it was drawn with, so a refresh after your own change doesn't refresh again.
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

export default function LiveRefresh({ stamp, check, seconds = 15 }: { stamp: string; check: () => Promise<string | null>; seconds?: number }) {
  const router = useRouter();
  const last = useRef(stamp);
  useEffect(() => {
    last.current = stamp;
  }, [stamp]);
  useEffect(() => {
    let down = 0;
    let dragging = false;
    let asking = false;
    const busy = () => {
      const el = document.activeElement;
      return down > 0 || dragging || !!document.querySelector("dialog[open], [data-live-busy]") || (!!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    };
    const tick = async () => {
      if (document.hidden || asking || busy()) return;
      asking = true;
      try {
        const now = await check();
        if (now && now !== last.current && !busy()) {
          last.current = now;
          router.refresh();
        }
      } catch {
        // Offline or the server restarting: try again next time.
      } finally {
        asking = false;
      }
    };
    const press = () => down++;
    const lift = () => (down = Math.max(0, down - 1));
    const reset = () => (down = 0);
    const dragOn = () => (dragging = true);
    const dragOff = () => (dragging = false);
    const shown = () => !document.hidden && void tick();
    const opts = { capture: true } as const;
    window.addEventListener("pointerdown", press, opts);
    window.addEventListener("pointerup", lift, opts);
    window.addEventListener("pointercancel", lift, opts);
    window.addEventListener("blur", reset);
    window.addEventListener("dragstart", dragOn, opts);
    window.addEventListener("dragend", dragOff, opts);
    window.addEventListener("drop", dragOff, opts);
    document.addEventListener("visibilitychange", shown);
    window.addEventListener("focus", shown);
    const timer = window.setInterval(tick, seconds * 1000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", press, opts);
      window.removeEventListener("pointerup", lift, opts);
      window.removeEventListener("pointercancel", lift, opts);
      window.removeEventListener("blur", reset);
      window.removeEventListener("dragstart", dragOn, opts);
      window.removeEventListener("dragend", dragOff, opts);
      window.removeEventListener("drop", dragOff, opts);
      document.removeEventListener("visibilitychange", shown);
      window.removeEventListener("focus", shown);
    };
  }, [check, router, seconds]);
  return null;
}
