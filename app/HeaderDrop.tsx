"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

// A header button whose panel opens right under the header (no pop-up), the page's width: the gear, the 🔍 search.
// Tap the button again or × to close (not a tap outside, so a half-filled form isn't lost). `children` gets close().
export default function HeaderDrop({
  label,
  ariaLabel,
  title,
  className,
  children,
}: {
  label: ReactNode;
  ariaLabel: string;
  title: string;
  className: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  // Its scrolling part ends above the screen's bottom (and the new view's bottom bar), wherever the header sits, so the
  // end of a long panel (Organization settings → Public page → Photos) can be reached (Earl, Dec 27).
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const fit = () => {
      const el = box.current;
      if (!el) return;
      const top = Math.max(0, el.getBoundingClientRect().top);
      el.style.maxHeight = `${Math.max(240, window.innerHeight - top - 112)}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, { passive: true });
    return () => {
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", fit);
    };
  }, [open]);
  return (
    <>
      <button
        type="button"
        aria-label={ariaLabel}
        title={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`${className} ${open ? "bg-zinc-100 dark:bg-zinc-800" : ""}`}
      >
        {label}
      </button>
      {open && (
        // Under the header (its nearest positioned box), over the page.
        <div className="absolute inset-x-0 top-full z-20 px-4 pt-2">
          <div className="mx-auto max-w-3xl rounded-2xl bg-white p-3 text-left text-zinc-900 shadow-lg dark:text-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">{title}</span>
              <button
                type="button"
                aria-label="Close"
                onClick={close}
                className="rounded-full px-2 text-lg leading-none text-zinc-400 hover:text-zinc-700"
              >
                ×
              </button>
            </div>
            <div ref={box} className="max-h-[75dvh] overflow-y-auto overscroll-contain p-1 pb-4">
              {children(close)}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
