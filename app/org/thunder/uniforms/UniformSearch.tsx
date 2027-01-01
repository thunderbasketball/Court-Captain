"use client";

import { useState } from "react";
import { CardPanel, PanelIcon, iconBtn } from "../../../CardIcons";
import { inputCls } from "../../../ui";

export const SEARCH_PANEL = "uniform-search";

// One searchable line: a player on the current list (with the order they went in, or not sent yet), or in a past order.
export type UniformHit = {
  key: string;
  name: string; // jersey name
  player: string; // first and last name
  team: string;
  number: string | null;
  size: string | null;
  where: string; // "Current · Order #20261120", "Current · Not sent yet", "Order #20261120"
};

// The Uniforms card's 🔍 (top right, by the gear): opens the search right in the card.
export function UniformSearchIcon() {
  return (
    <PanelIcon id={SEARCH_PANEL} label="Search uniforms" className={iconBtn}>
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden className="size-5">
        <circle cx="8.5" cy="8.5" r="5.5" />
        <path d="m13 13 4.5 4.5" />
      </svg>
    </PanelIcon>
  );
}

// Search the current list and past orders: a first or last name, team, jersey number (22 or #22), size or order number.
export function UniformSearch({ hits }: { hits: UniformHit[] }) {
  return (
    <CardPanel id={SEARCH_PANEL} className="mb-4 space-y-2 rounded-xl bg-zinc-50 p-3 dark:bg-white/5">
      <SearchBox hits={hits} autoFocus placeholder="First or last name, team, #number, size or order" label="Search current and past uniform orders" none="No matches in current or past orders." />
    </CardPanel>
  );
}

// The box at the top of Past orders, always showing: finds as you type, in past orders only.
export function PastOrderSearch({ hits }: { hits: UniformHit[] }) {
  return (
    <div className="mb-3 space-y-2">
      <SearchBox hits={hits} placeholder="Search past orders: name, #number, team, size or order" label="Search past orders" none="No matches in past orders." />
    </div>
  );
}

function SearchBox({ hits, autoFocus, placeholder, label, none }: { hits: UniformHit[]; autoFocus?: boolean; placeholder: string; label: string; none: string }) {
  const [q, setQ] = useState("");
  const words = q.trim().toLowerCase().replace(/#/g, "").split(/\s+/).filter(Boolean);
  const found = words.length
    ? hits.filter((h) => {
        const hay = `${h.name} ${h.player} ${h.team} ${h.size ?? ""} ${h.where}`.toLowerCase().replace(/#/g, "");
        // A number alone matches a jersey number exactly (22 isn't 2), or an order number.
        return words.every((w) => (/^\d{1,2}$/.test(w) ? h.number === w : hay.includes(w)));
      })
    : [];
  // Grouped: each player (A to Z by last name), then each team they were on, then its lines (current first, then newest order).
  const groups = groupHits(found);
  return (
    <>
      <input
        type="search"
        autoFocus={autoFocus}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className={inputCls}
      />
      {words.length > 0 &&
        (found.length ? (
          <>
            <p className="text-xs text-zinc-500">
              {groups.length} player{groups.length === 1 ? "" : "s"} · {found.length} uniform{found.length === 1 ? "" : "s"}
              {groups.length > 30 ? " (first 30 players)" : ""}
            </p>
            <div className="space-y-2">
              {groups.slice(0, 30).map((g) => (
                <div key={g.key} className="overflow-hidden rounded-lg bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
                  <p className="bg-zinc-100 px-3 py-1.5 text-sm font-semibold dark:bg-white/10">
                    {g.player} <span className="font-normal tracking-wide text-zinc-500">· {g.name}</span>
                  </p>
                  {g.teams.map((t) => (
                    <div key={t.team} className="border-t border-zinc-100 dark:border-white/5">
                      <p className="px-3 pt-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">{t.team}</p>
                      <ul className="divide-y divide-zinc-100 dark:divide-white/5">
                        {t.lines.map((h) => (
                          <li key={h.key} className="grid grid-cols-[1fr_3rem_3rem] items-center gap-2 px-3 py-1 text-sm">
                            <span className="min-w-0 truncate text-xs text-zinc-500">{h.where}</span>
                            <span className="text-right tabular-nums">{h.number ? `#${h.number}` : "—"}</span>
                            <span className="text-right">{h.size ?? "—"}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm text-zinc-500">{none}</p>
        ))}
    </>
  );
}

type HitGroup = { key: string; player: string; name: string; teams: { team: string; lines: UniformHit[] }[] };

export function groupHits(found: UniformHit[]): HitGroup[] {
  const byPlayer = new Map<string, HitGroup>();
  for (const h of found) {
    const key = h.player.trim().toLowerCase() || h.name.toLowerCase();
    let g = byPlayer.get(key);
    if (!g) byPlayer.set(key, (g = { key, player: h.player || h.name, name: h.name, teams: [] }));
    let t = g.teams.find((x) => x.team === h.team);
    if (!t) g.teams.push((t = { team: h.team, lines: [] }));
    t.lines.push(h);
  }
  const last = (g: HitGroup) => `${g.player.split(" ").slice(-1)[0]} ${g.player}`.toLowerCase();
  return [...byPlayer.values()].sort((a, b) => last(a).localeCompare(last(b)));
}
