"use client";

// The banner's "Your next game" (Earl, Dec 7: the page driven by the visitor's teams): the soonest coming game of their
// teams (own or followed), with the gym's note and a countdown to it. None: the banner's usual countdown (`fallback`).
import type { ReactNode } from "react";
import { zonedTime } from "@/lib/time";
import Countdown from "./Countdown";
import type { StripTeam } from "./MyTeamsStrip";
import { useMine } from "./mine";
import { clock, dayLabel } from "./parts";

export default function YourNext({
  teams,
  today,
  live,
  fallback,
}: {
  teams: StripTeam[];
  today: string;
  live: boolean;
  fallback: ReactNode;
}) {
  const { ids } = useMine();
  const next = teams
    .filter((t) => ids.has(t.id) && t.next)
    .map((t) => ({ t, n: t.next! }))
    .sort((a, b) =>
      `${a.n.day} ${a.n.starts ?? "99"}`.localeCompare(
        `${b.n.day} ${b.n.starts ?? "99"}`,
      ),
    )[0];
  if (!next) return <>{fallback}</>;
  const { t, n } = next;
  const at = n.starts
    ? zonedTime(
        +n.day.slice(0, 4),
        +n.day.slice(5, 7),
        +n.day.slice(8, 10),
        +n.starts.slice(0, 2),
        +n.starts.slice(3, 5),
      ).getTime()
    : null;
  return (
    <div className="mt-4 rounded-2xl bg-white/10 p-3 ring-1 ring-white/20 backdrop-blur">
      <p className="text-xs font-bold tracking-widest text-amber-300 uppercase">
        ⭐ Your next game
      </p>
      <p className="mt-1 text-lg leading-tight font-extrabold">
        {t.name}{" "}
        <span className="font-semibold text-white/80">
          {n.home ? "vs" : "at"}
        </span>{" "}
        {n.opponent}
      </p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/85">
        <span className="font-semibold">
          {n.day === today ? "Today" : dayLabel(n.day)} · {clock(n.starts)}
        </span>
        {n.gym && <span>{n.gym}</span>}
        {n.map && (
          <a
            href={n.map}
            target="_blank"
            rel="noopener"
            className="rounded-full bg-white px-3 py-0.5 text-xs font-bold text-scenic-navy"
          >
            Directions
          </a>
        )}
      </p>
      {/* The gym's note for that game (e.g. bring your own basketballs). */}
      {!!n.note?.length && (
        <div className="mt-2 rounded-xl bg-amber-300/15 px-2.5 py-1.5 text-xs text-amber-100 ring-1 ring-amber-300/30">
          <p className="font-bold text-amber-300">📌 Gym note</p>
          <ul className="mt-0.5 list-disc pl-4">
            {n.note.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      )}
      {!live && at && <Countdown at={at} />}
    </div>
  );
}
