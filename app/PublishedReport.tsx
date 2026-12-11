"use client";

import { useRef, useState } from "react";
import type { Ok, PubChange, PubGame, Publish, PublishedDay, PublishedDayRow } from "@/lib/published-report";
import { loadPublishedDay } from "./published-report-actions";

// 📊 Reports → 📰 Published Games (lib/published-report): a card a Game Day, loaded as it opens: each publish, oldest
// first. The first opens to every game, each one after to what changed, with each team's green ✓.
const long = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const clock = (t: string | null) => {
  if (!t) return "No time";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const n = (x: number, word: string) => `${x} ${word}${x === 1 ? "" : "s"}`;
const card = "overflow-hidden rounded-xl bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10";
const head = "cursor-pointer list-none select-none px-3 py-2.5 text-sm font-semibold [&::-webkit-details-marker]:hidden";
const arrow = "mr-1 inline-block text-zinc-400 transition";

function Team({ name, ok, current }: { name: string; ok: Ok; current: boolean }) {
  if (name === "TBD") return <span className="text-zinc-500">TBD</span>;
  const [mark, said, tone] =
    ok === "now"
      ? ["✓", "confirmed", "text-emerald-700 dark:text-emerald-300"]
      : ok === "was"
        ? ["✓", "confirmed, before it changed", "text-amber-700 dark:text-amber-300"]
        : current
          ? ["○", "not confirmed", "text-red-700 dark:text-red-300"]
          : ["", "", ""];
  return (
    <span className="block break-words">
      {mark && (
        <span className={`mr-1 font-bold ${tone}`} aria-hidden>
          {mark}
        </span>
      )}
      <span className="font-semibold">{name}</span>
      {said && <span className={`text-xs ${tone}`}> {said}</span>}
    </span>
  );
}

function Game({ g, day, children }: { g: PubGame; day: string; children?: React.ReactNode }) {
  return (
    <>
      <p className="text-xs text-zinc-500">
        {g.date !== day && `${long(g.date)} · `}
        {clock(g.starts)} · {g.place} · {g.group}
      </p>
      <Team name={g.home} ok={g.homeOk} current={g.current} />
      <Team name={g.away} ok={g.awayOk} current={g.current} />
      {children}
    </>
  );
}

const KIND: Record<PubChange["kind"], [string, string]> = {
  added: ["＋ Game added", "text-emerald-700 dark:text-emerald-300"],
  removed: ["－ Game taken off", "text-red-700 dark:text-red-300"],
  changed: ["🔁 Changed", "text-amber-800 dark:text-amber-300"],
};

const row = "rounded-lg bg-zinc-50 px-3 py-2 text-sm ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10";

function One({ p, day }: { p: Publish; day: string }) {
  const title = p.at ? `${p.level} · ${p.first ? "First published" : "Published again"} ${p.at}` : `${p.level} · Changed since, without publishing again`;
  if (!p.first && !p.changes.length)
    return (
      <p className="px-3 py-1 text-xs text-zinc-500">
        {title} · {p.by} · no changes
      </p>
    );
  return (
    <details className={`group/p ${card}`}>
      <summary className={head}>
        <span className={`${arrow} group-open/p:rotate-90`}>›</span>
        {title}
        <span className="font-normal text-zinc-500">
          {" "}
          ({p.first ? n(p.games.length, "game") : n(p.changes.length, "change")}
          {p.by && ` · ${p.by}`})
        </span>
      </summary>
      <ul className="space-y-1.5 border-t border-zinc-100 p-2 dark:border-white/5">
        {p.games.map((g, i) => (
          <li key={i} className={row}>
            <Game g={g} day={day}>
              {!g.current && <p className="text-xs text-zinc-500">Changed or taken off since</p>}
            </Game>
          </li>
        ))}
        {p.changes.map((c, i) => (
          <li key={i} className={row}>
            <p className={`text-xs font-semibold break-words ${KIND[c.kind][1]}`}>
              {KIND[c.kind][0]}
              {c.what.length > 0 && `: ${c.what.join("; ")}`}
            </p>
            <Game g={c.game} day={day} />
          </li>
        ))}
      </ul>
    </details>
  );
}

function Day({ d, leagues }: { d: PublishedDayRow; leagues: boolean }) {
  const [data, setData] = useState<PublishedDay | "failed" | null>(null);
  const asked = useRef(false);
  const load = async () => {
    if (asked.current) return;
    asked.current = true;
    setData(null);
    const r = await loadPublishedDay(d.programId, d.day).catch(() => null);
    if (!r) asked.current = false; // opened again: asked again
    setData(r ?? "failed");
  };
  return (
    <details className={`group/d ${card}`} onToggle={(e) => e.target === e.currentTarget && e.currentTarget.open && void load()}>
      <summary className={head}>
        <span className={`${arrow} group-open/d:rotate-90`}>›</span>
        {long(d.day)}
        <span className="font-normal text-zinc-500">
          {" "}
          ({leagues && `${d.program} · `}
          {n(d.games, "game")} · published {n(d.publishes, "time")})
        </span>
      </summary>
      <div className="space-y-2 border-t border-zinc-100 p-2 dark:border-white/5">
        {data === null ? (
          <p className="px-1 text-sm text-zinc-500">Loading…</p>
        ) : data === "failed" ? (
          <p className="px-1 text-sm text-red-700 dark:text-red-300">That didn&apos;t load. Close it and open it again.</p>
        ) : (
          <>
            {data.games > 0 && (
              <p className="px-1 text-sm">
                <span className="font-semibold text-emerald-700 dark:text-emerald-300">✓ {data.both} confirmed by both teams</span> · {data.one} by one team ·{" "}
                {data.games - data.both - data.one} by neither
              </p>
            )}
            {data.down.length > 0 && <p className="px-1 text-sm text-amber-800 dark:text-amber-300">{data.down.join(" and ")}: not published right now.</p>}
            {data.publishes.map((p) => (
              <One key={p.key} p={p} day={d.day} />
            ))}
          </>
        )}
      </div>
    </details>
  );
}

export default function PublishedReport({ days }: { days: PublishedDayRow[] }) {
  const leagues = new Set(days.map((d) => d.programId)).size > 1;
  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">
        Open a date for each time it was published: the first shows every game, the ones after only what changed. Green ✓: a coach confirmed the game as it is
        now. Amber ✓: confirmed before it changed.
      </p>
      {days.map((d) => (
        <Day key={`${d.programId} ${d.day}`} d={d} leagues={leagues} />
      ))}
    </div>
  );
}
