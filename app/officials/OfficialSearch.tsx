"use client";

import { useRef, useState, type ReactNode } from "react";
import { inputCls } from "../ui";

// Search the Officials card: name, cell, email or User ID. Each official's row carries a hidden [data-official-q] with
// what it matches on; rows that don't match hide, Level groups with a match open, and groups without one hide.
// Clearing it puts every group back as it was (closed).
export default function OfficialSearch({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<number | null>(null);
  const run = (text: string) => {
    setQ(text);
    const words = text.toLowerCase().replace(/[()\-.\s]+/g, " ").trim().split(" ").filter(Boolean);
    const groups = new Map<HTMLDetailsElement, boolean>();
    let n = 0;
    for (const m of root.current?.querySelectorAll<HTMLElement>("[data-official-q]") ?? []) {
      const row = m.closest("li");
      if (!row) continue;
      const up = row.parentElement?.parentElement; // the Level card: <details><summary/><ul><li>…
      const group = up instanceof HTMLDetailsElement ? up : null;
      const hit = !words.length || words.every((w) => (m.dataset.officialQ ?? "").includes(w));
      row.style.display = hit ? "" : "none";
      if (hit) n++;
      if (group) groups.set(group, (groups.get(group) ?? false) || hit);
    }
    for (const [g, any] of groups) {
      const box = g.parentElement?.classList.contains("relative") ? g.parentElement : g;
      box.style.display = any ? "" : "none";
      g.open = words.length ? any : false;
    }
    setFound(words.length ? n : null);
  };
  return (
    <div ref={root}>
      <div className="mb-2 flex items-center gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => run(e.target.value)}
          placeholder="Search officials: name, cell, email or User ID"
          aria-label="Search officials"
          className={inputCls}
        />
        {found !== null && <span className="shrink-0 text-xs text-zinc-500 tabular-nums">{found} found</span>}
      </div>
      {found === 0 && <p className="mb-2 text-sm text-zinc-500">No official matches &ldquo;{q}&rdquo;.</p>}
      {children}
    </div>
  );
}
