import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { groupWeeks, weekEnd, type WeekGame } from "@/lib/official-weeks";
import { TZ } from "@/lib/time";
import SubCard from "../SubCard";

const short = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const dayName = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" });
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function Game({ g }: { g: WeekGame }) {
  const scored = g.homeScore !== null && g.awayScore !== null;
  return (
    <li className="rounded-lg bg-zinc-50 px-3 py-2 text-sm dark:bg-white/5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="font-medium tabular-nums">
          {clock(g.start)}
          {g.court && <span className="font-normal text-zinc-500"> · {g.court}</span>}
        </span>
        <span className="text-xs text-zinc-500">{g.kind === "League" ? g.orgName : (g.league ?? g.kind)}</span>
      </div>
      <div>
        {g.home}
        {scored ? <span className="font-semibold tabular-nums"> {g.homeScore}–{g.awayScore} </span> : <span className="text-zinc-500"> vs </span>}
        {g.away}
      </div>
      <div className="mt-0.5 text-xs">
        {g.spots.map((s, i) => (
          <span key={s.position}>
            {i > 0 && " · "}
            {s.name ? (
              <span className="text-zinc-600 dark:text-zinc-300">
                {s.name}
                {s.answer === "yes" ? " ✓" : s.answer === "no" ? " ✗" : ""}
              </span>
            ) : (
              <span className="font-medium text-red-600 dark:text-red-400">Open spot</span>
            )}
          </span>
        ))}
      </div>
    </li>
  );
}

// 📅 Games on an officials group's At a Glance (Earl, Dec 21): the season's games by week (past weeks greyed, still
// there to open; this week open), each week's days, each day's gyms, each gym's games with its referees (✓ / ✗: their
// answer) and the final score once entered. For its Owners, Admins, Directors of Officials and Schedulers (checked here).
export default async function GroupWeeksCard({ user, org }: { user: SessionUser; org: string }) {
  const weeks = await groupWeeks({ pool: db, now: () => new Date() }, user, org);
  if (!weeks) return null;
  if (!weeks.length) return <p className="text-sm text-zinc-500">No games for this season yet.</p>;
  return (
    <div className="space-y-2">
      {weeks.map((w) => (
        <div key={w.monday} className={w.past ? "opacity-55 hover:opacity-100 focus-within:opacity-100" : ""}>
          <SubCard
            title={`${w.current ? "This week · " : ""}${short(w.monday)} – ${short(weekEnd(w.monday))}`}
            count={plural(w.games, "game")}
            warn={!w.past && w.open > 0}
            open={w.current}
            sub={!w.past && w.open > 0 ? <span className="text-xs text-amber-700 dark:text-amber-400">{plural(w.open, "open spot")}</span> : undefined}
          >
            <div className="space-y-2">
              {w.days.map((d) => (
                <SubCard key={d.date} title={dayName(d.date)} count={plural(d.games, "game")}>
                  <div className="space-y-2">
                    {d.gyms.map((gym) => (
                      <SubCard
                        key={gym.key}
                        title={gym.place}
                        count={plural(gym.games.length, "game")}
                        sub={!w.past && gym.open > 0 ? <span className="text-xs text-red-600 dark:text-red-400">{plural(gym.open, "open spot")}</span> : undefined}
                      >
                        <ul className="space-y-1.5">
                          {gym.games.map((g) => (
                            <Game key={g.id} g={g} />
                          ))}
                        </ul>
                      </SubCard>
                    ))}
                  </div>
                </SubCard>
              ))}
            </div>
          </SubCard>
        </div>
      ))}
    </div>
  );
}
