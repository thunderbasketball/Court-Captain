import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { myPastOfficiating } from "@/lib/officiating-schedule";
import { TZ } from "@/lib/time";
import SubCard from "../SubCard";

const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
const clock = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

// 📅 Past games (Earl, Dec 21): an official's own games of the last 8 weeks, newest first, by day: the teams (with the
// final score of a League game once entered), the time, gym, their referee spot and partner. Read only.
export default async function PastOfficiating({ user }: { user: SessionUser }) {
  const games = await myPastOfficiating({ pool: db, now: () => new Date() }, user.coachId);
  const days = [...new Set(games.map((g) => day(g.start)))];
  return (
    <SubCard title="📅 Past games" count={games.length}>
      {games.length ? (
        <div className="space-y-3">
          <p className="text-xs text-zinc-500">The last 8 weeks, newest first.</p>
          {days.map((d) => (
            <div key={d}>
              <h4 className="mb-1 text-xs font-semibold uppercase text-zinc-500">{d}</h4>
              <ul className="space-y-1.5">
                {games
                  .filter((g) => day(g.start) === d)
                  .map((g) => (
                    <li key={g.id} className="rounded-lg bg-zinc-50 px-3 py-2 text-sm dark:bg-white/5">
                      <div className="font-medium">
                        {g.home}
                        {g.homeScore !== null && g.awayScore !== null ? (
                          <span className="tabular-nums"> {g.homeScore}–{g.awayScore} </span>
                        ) : (
                          <span className="text-zinc-500"> vs </span>
                        )}
                        {g.away}
                      </div>
                      <div className="text-xs text-zinc-500">
                        {clock(g.start)} · {g.place} · Referee {g.position} · {g.partner ? `with ${g.partner}` : "no partner"} · {g.league ?? g.group}
                      </div>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-zinc-500">No games in the last 8 weeks.</p>
      )}
    </SubCard>
  );
}
