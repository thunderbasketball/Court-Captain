"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ScoreGame } from "@/lib/scores";
import { timeLabel } from "@/lib/time";
import DirectionsLink from "../DirectionsLink";
import { saveGameScore } from "./actions";
import GymNote from "../GymNote";
import Incidents from "./Incidents";
import WrittenIn from "./WrittenIn";
import OfficialNotes from "./OfficialNotes";

const weekday = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const box =
  "w-14 rounded-lg border border-zinc-300 bg-white px-2 py-1.5 text-center text-base tabular-nums dark:border-white/15 dark:bg-zinc-900";

// The Scores card's games, by Game Day (newest first; today's open), then by gym (Earl, Dec 12: completed games on a
// closed card in each gym). Each game: home (on top, as on the scoresheet) and away with a score box each,
// or a forfeit, and Save. Saved ones show the final and who entered it (tap to change). Under each: its technicals and
// ejections, and + Technical or ejection (app/scores/Incidents).
// viewOnly: viewing the app as someone else: their games as they see them, nothing saved (the server refuses it too).
export default function ScoresList({ games, today, viewOnly = false }: { games: ScoreGame[]; today: string; viewOnly?: boolean }) {
  if (!games.length) return <p className="text-sm text-zinc-500">No games to score yet: they show here on their Game Day.</p>;
  const days = [...new Set(games.map((g) => g.day))];
  return (
    <div className="space-y-2">
      {viewOnly && <p className="text-xs text-zinc-500">Viewing as someone else: what they see here. Saving is off.</p>}
      {days.map((d) => {
        const list = games.filter((g) => g.day === d);
        const left = list.filter((g) => g.homeScore === null && !g.forfeit).length;
        return (
          <details key={d} open={d === days[0] || left > 0} className="overflow-hidden rounded-lg ring-1 ring-zinc-950/10 dark:ring-white/10">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 [&::-webkit-details-marker]:hidden">
              <span className="font-semibold">
                {weekday(d)}
                {d === today && <span className="font-normal text-zinc-500"> · today</span>}
              </span>
              <span className={`text-xs font-medium ${left ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-400"}`}>
                {left ? `${left} to enter` : "All entered ✓"}
              </span>
            </summary>
            <div className="space-y-2 border-t border-zinc-100 p-2 dark:border-white/5">
              {byGym(list).map(([gym, games]) => (
                <GymGames key={gym} gym={gym} games={games} open={days.length === 1 || byGym(list).length === 1} viewOnly={viewOnly} />
              ))}
            </div>
          </details>
        );
      })}
    </div>
  );
}

const isDone = (g: ScoreGame) => g.homeScore !== null || g.forfeit !== null;

// A Game Day's games by gym (Earl, Dec 12), A to Z, each gym's games in the order given (by time).
function byGym(list: readonly ScoreGame[]): [string, ScoreGame[]][] {
  const m = new Map<string, ScoreGame[]>();
  for (const g of list) {
    const k = g.gym ?? "Gym not set";
    (m.get(k) ?? m.set(k, []).get(k)!).push(g);
  }
  return [...m].sort(([a], [b]) => a.localeCompare(b));
}

// One gym's games: those still to enter, then the completed ones on a card closed at first (Earl, Dec 12). A gym
// with games left starts open; one with all entered starts closed.
function GymGames({ gym, games, open, viewOnly }: { gym: string; games: ScoreGame[]; open: boolean; viewOnly: boolean }) {
  const left = games.filter((g) => !isDone(g));
  const done = games.filter(isDone);
  return (
    <details open={open || left.length > 0} className="group/gym overflow-hidden rounded-lg bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 text-sm font-semibold">
          <span className="mr-1 inline-block text-zinc-400 transition group-open/gym:rotate-90">›</span>
          {gym}
        </span>
        <span className={`shrink-0 text-xs font-medium ${left.length ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-400"}`}>
          {left.length ? `${left.length} to enter` : "All entered ✓"}
        </span>
      </summary>
      {left.length > 0 && (
        <ul className="divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-white/5 dark:border-white/5">
          {left.map((g) => (
            <ScoreRow key={g.id} g={g} viewOnly={viewOnly} />
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <details className="group/done border-t border-zinc-100 dark:border-white/5">
          <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
            <span className="font-medium text-emerald-700 dark:text-emerald-400">
              <span className="mr-1 inline-block text-zinc-400 transition group-open/done:rotate-90">›</span>✓ Completed
            </span>
            <span className="text-xs text-zinc-500">
              {done.length} game{done.length === 1 ? "" : "s"}
            </span>
          </summary>
          <ul className="divide-y divide-zinc-100 border-t border-zinc-100 bg-zinc-50/60 dark:divide-white/5 dark:border-white/5 dark:bg-white/5">
            {done.map((g) => (
              <ScoreRow key={g.id} g={g} viewOnly={viewOnly} />
            ))}
          </ul>
        </details>
      )}
    </details>
  );
}

// A saved score (Earl, Dec 6): white on a colored box so it stands out; the winner's blue, the other's gray.
function ScoreBox({ n, won }: { n: number | null; won: boolean }) {
  return (
    <span className={`ml-1 inline-block min-w-9 rounded-md px-2 py-0.5 text-center font-bold tabular-nums text-white ${won ? "bg-thunder-blue" : "bg-zinc-500 dark:bg-zinc-600"}`}>
      {n}
    </span>
  );
}

function ScoreRow({ g, viewOnly }: { g: ScoreGame; viewOnly: boolean }) {
  const router = useRouter();
  const done = isDone(g);
  const [edit, setEdit] = useState(!done);
  const [away, setAway] = useState(g.awayScore?.toString() ?? "");
  const [home, setHome] = useState(g.homeScore?.toString() ?? "");
  const [forfeit, setForfeit] = useState<"" | "home" | "away">(g.forfeit ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 3);
  // Scores open 45 minutes after the start (checked again on the server); until then the game is grayed out, a forfeit allowed.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!g.scoreOpens || g.scoreOpens <= Date.now()) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [g.scoreOpens]);
  const locked = !!g.scoreOpens && now < g.scoreOpens;
  const ready = !!forfeit || (!locked && !!home && !!away) || (done && !home && !away);
  const opensLabel = g.scoreOpens ? new Date(g.scoreOpens).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) : "";
  const save = () =>
    start(async () => {
      setErr(null);
      const r = await saveGameScore(g.id, { home, away, forfeit });
      if (!r.ok) return setErr(r.message);
      setEdit(false);
      router.refresh();
    });
  return (
    <li className={`space-y-1.5 px-3 py-2.5 text-sm ${locked && !done && !forfeit ? "bg-zinc-50 opacity-60 dark:bg-white/5" : ""}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-xs text-zinc-500">
          {g.starts ? timeLabel(g.starts) : "Time TBA"} · {g.group}
          {g.court && ` · ${g.court}`}
          <DirectionsLink href={g.map} />
          <GymNote note={g.note} />
        </p>
        {edit && (
          <span className="flex shrink-0 items-center gap-2">
            {done && (
              <button type="button" onClick={() => setEdit(false)} className="text-sm text-zinc-500">
                Cancel
              </button>
            )}
            {/* Ready: a forfeit checked, or both scores typed (once scores are open); a saved result can also be cleared. */}
            <button
              type="button"
              disabled={busy || !ready || viewOnly}
              onClick={save}
              className="rounded-full bg-thunder-blue px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy ? "Saving…" : forfeit ? "Save forfeit" : !home && !away && done ? "Clear" : "Save"}
            </button>
          </span>
        )}
      </div>
      {!edit ? (
        <button type="button" onClick={() => setEdit(true)} className="flex w-full items-center justify-between gap-2 text-left">
          <span className="min-w-0">
            {g.forfeit ? (
              <>
                <span className="font-medium">{g.forfeit === "home" ? g.away : g.home}</span> wins by forfeit
                <span className="text-zinc-500"> ({g.forfeit === "home" ? g.home : g.away} forfeited)</span>
              </>
            ) : (
              <>
                <span className="font-medium">{g.home}</span> <ScoreBox n={g.homeScore} won={(g.homeScore ?? 0) > (g.awayScore ?? 0)} />
                <span className="text-zinc-500"> vs </span>
                <span className="font-medium">{g.away}</span> <ScoreBox n={g.awayScore} won={(g.awayScore ?? 0) > (g.homeScore ?? 0)} />
              </>
            )}
            {g.scoredBy && <span className="block text-xs text-zinc-400">Final · entered by {g.scoredBy}</span>}
          </span>
          <span className="shrink-0 text-xs font-medium text-thunder-blue">Change</span>
        </button>
      ) : (
        <div className="space-y-2">
          {locked && !forfeit && (
            <p className="text-xs text-zinc-500">
              Scores open at {opensLabel} (45 minutes after the start). A forfeit can be checked any time.
            </p>
          )}
          <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 gap-y-1.5">
            {/* Home on top, as on the scoresheet (Earl, Dec 12). */}
            {([
              ["home", g.home, home, setHome],
              ["away", g.away, away, setAway],
            ] as const).map(([side, name, v, set]) => (
              <div key={side} className="contents">
                <span className={`min-w-0 truncate ${forfeit === side ? "text-red-700 line-through dark:text-red-300" : ""}`}>
                  <span className="text-xs text-zinc-500 no-underline">{side === "away" ? "Away" : "Home"} · </span>
                  {name}
                </span>
                <label className="flex items-center gap-1 text-xs text-zinc-600 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    checked={forfeit === side}
                    onChange={(e) => setForfeit(e.target.checked ? side : "")}
                    aria-label={`${name} forfeited`}
                    className="size-5 accent-red-600"
                  />
                  Forfeit
                </label>
                <input
                  inputMode="numeric"
                  aria-label={`${name} score`}
                  disabled={!!forfeit || locked}
                  placeholder={forfeit ? "—" : ""}
                  className={`${box} disabled:bg-zinc-100 disabled:opacity-60 dark:disabled:bg-white/5`}
                  value={forfeit ? "" : v}
                  onChange={(e) => set(digits(e.target.value))}
                />
              </div>
            ))}
          </div>
          {err && <p className="text-xs text-red-600 dark:text-red-400">{err}</p>}
        </div>
      )}
      {/* Technicals and ejections: once there's a result, or while entering one (optional; as many as needed). */}
      {(done || edit) && !locked && <Incidents gameId={g.id} home={g.home} away={g.away} list={g.incidents} viewOnly={viewOnly} />}
      {locked && g.incidents.length > 0 && <Incidents gameId={g.id} home={g.home} away={g.away} list={g.incidents} viewOnly />}
      {/* Players written in on the scoresheet (lib/written-in): to the team's organization and the League's To Do. */}
      {(done || edit) && !locked && <WrittenIn gameId={g.id} home={g.home} away={g.away} list={g.writtenIn} viewOnly={viewOnly} />}
      {/* The officials' notes on it (read only here). */}
      <OfficialNotes gameId={g.id} list={g.officialNotes} />
    </li>
  );
}
