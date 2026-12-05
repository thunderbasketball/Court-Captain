"use client";

import { useEffect } from "react";

// Always one page (Earl, Dec 4): each sheet is laid out at the printed width (Letter less the margins), measured, and
// shrunk to fit the printed height when it's taller (long rosters, names that wrap, a logo), with room to spare for
// printers that keep a wider edge. Runs again when fonts finish loading and just before printing.
const LIMIT_IN = 9.8; // of the 10.3in between the 0.35in margins
export default function FitOnePage() {
  useEffect(() => {
    const fit = () => {
      for (const el of document.querySelectorAll<HTMLElement>(".sheet-inner")) {
        el.style.zoom = "";
        const h = el.getBoundingClientRect().height;
        const limit = LIMIT_IN * 96;
        if (h > limit) el.style.zoom = String(Math.floor((limit / h) * 1000) / 1000);
      }
    };
    fit();
    document.fonts?.ready.then(fit);
    window.addEventListener("beforeprint", fit);
    return () => window.removeEventListener("beforeprint", fit);
  }, []);
  return null;
}
