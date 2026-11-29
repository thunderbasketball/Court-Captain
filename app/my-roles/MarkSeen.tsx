"use client";

// Put inside Registrations: once it's actually on screen (its card opened), My Roles' $ badge for this organization is
// cleared. A closed card's contents aren't on screen, so nothing happens until it's opened.
import { useEffect, useRef } from "react";
import { seenRegistrations } from "./actions";

export default function MarkSeen({ org }: { org: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let done = false;
    const io = new IntersectionObserver((entries) => {
      if (done || !entries.some((e) => e.isIntersecting)) return;
      done = true;
      io.disconnect();
      void seenRegistrations(org);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [org]);
  return <span ref={ref} aria-hidden className="block h-px" />;
}
