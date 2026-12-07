"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PlayedGame, PlayedGames as Played } from "@/lib/officials-worked";
import { TZ } from "@/lib/time";
import { setWorkedAction } from "./actions";

const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

// Played games (lib/officials-worked.ts): the group's games of the last 14 days, newest first, each referee spot with who
// worked it. Change it to who actually did (or nobody); it saves at once and is marked with who fixed it.
export default function PlayedGames({ org, played }: { org: string; played: Played }) {
  const days = new Map<string, PlayedGame[]>();
  for (const g of played.games) (days.get(g.day) ?? days.set(g.day, []).get(g.day)!).push(g);
  const empty = played.games.reduce((n, g) => n + g.spots.filter((s) => !s.official).length, 0);
  return (
    <details className="group/p mt-3 rounded-xl bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 font-semibold select-none [&::-webkit-details-marker]:hidden">
        <span>
          Played games: who worked{" "}
          <span className={`font-normal ${empty ? "text-amber-700 dark:text-amber-400" : "text-zinc-500"}`}>({empty ? `${empty} spots with nobody` : `${played.games.length} games`})</span>
        </span>
      </summary>
      <div className="space-y-3 border-t border-zinc-100 p-3 dark:border-white/5">
        <p className="text-xs text-zinc-500">
          The last 14 days. Change a spot to who actually officiated (a swap at the gym, a no-show, or nobody on the board); it saves at once. Pay, game counts and
          the Officiating Review go by it.
        </p>
        {played.games.length === 0 && <p className="text-sm text-zinc-500">No played games in the last 14 days.</p>}
        {[...days].map(([day, games]) => (
          <div key={day}>
            <h4 className="text-sm font-semibold">{dayLabel(day)}</h4>
            <ul className="divide-y divide-zinc-100 dark:divide-white/5">
              {games.map((g) => (
                <GameRow key={g.id} org={org} g={g} officials={played.officials} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}

function GameRow({ org, g, officials }: { org: string; g: PlayedGame; officials: Played["officials"] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const save = (position: number, officialId: string) =>
    start(async () => {
      setError(null);
      const r = await setWorkedAction(org, { gameId: g.id, position, officialId: officialId || null });
      if (!r.ok) setError(r.message);
      router.refresh();
    });
  return (
    <li className="py-2 text-sm">
      <p className="text-xs text-zinc-500">
        {time(g.start)} · {g.place}
      </p>
      <p>
        {g.away ? `${g.home} vs ${g.away}` : g.home}
      </p>
      <div className="mt-1 flex flex-wrap gap-2">
        {g.spots.map((s) => (
          <label key={s.position} className="flex items-center gap-1 text-xs">
            <span className="text-zinc-500">🦓 {g.spots.length > 1 ? s.position : ""}</span>
            <select
              aria-label={`${g.away ? `${g.home} vs ${g.away}` : g.home}: official ${s.position}`}
              disabled={busy}
              value={s.official?.id ?? ""}
              onChange={(e) => save(s.position, e.target.value)}
              className={`rounded-md px-2 py-1 ring-1 ${s.official ? "bg-white ring-zinc-300 dark:bg-zinc-900 dark:ring-white/15" : "bg-amber-50 ring-amber-300 dark:bg-amber-500/10 dark:ring-amber-500/40"}`}
            >
              <option value="">Nobody</option>
              {s.official && !officials.some((o) => o.id === s.official!.id) && <option value={s.official.id}>{s.official.name}</option>}
              {officials.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            {s.fixedBy && <span className="text-zinc-500">fixed by {s.fixedBy}</span>}
          </label>
        ))}
      </div>
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </li>
  );
}
