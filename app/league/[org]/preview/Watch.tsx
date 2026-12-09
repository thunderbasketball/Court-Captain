"use client";

// 🔥 Games to watch on the next Game Day, stacked (Earl, Dec 8). A visitor with teams (their own or ⭐ followed) sees
// the best games in those teams' divisions, their own lit; anyone else that day's best across the League. Only games
// whose two teams' Power Index is within GAP count; the TOP best (both strong and close) show, by time.
import type {
  PublicDay,
  PublicGame,
  PublicGroup,
  PublicTeam,
} from "@/lib/public-league";
import GamePeek from "./GamePeek";
import { GradeTag, Side } from "./GenderView";
import { useMine } from "./mine";
import { clock, tint } from "./parts";

const TOP = 4; // the most games shown
const GAP = 40; // a game to watch: the two teams' Power Index this close or closer

export default function Watch({
  day,
  groups,
  today,
}: {
  day: PublicDay;
  groups: PublicGroup[];
  today: string;
}) {
  const { lit: ids } = useMine(); // the visitor's teams and the page's organization's
  const team = new Map<string, PublicTeam>(
    groups.flatMap((g) => g.teams.map((t) => [t.id, t] as const)),
  );
  const pair = (g: PublicGame) =>
    [team.get(g.homeId!)!, team.get(g.awayId!)!] as const;
  const games = day.games
    .filter(
      (g) =>
        !g.final &&
        g.homeId &&
        g.awayId &&
        team.has(g.homeId) &&
        team.has(g.awayId),
    )
    .filter((g) => {
      const [a, b] = pair(g);
      return Math.abs(a.pi - b.pi) <= GAP;
    });
  // A match-up's draw: both strong and close (PI 0–1000).
  const draw = (g: PublicGame) => {
    const [a, b] = pair(g);
    return (a.pi + b.pi) / 2 - 1.5 * Math.abs(a.pi - b.pi);
  };
  const mineGroups = new Set(
    groups
      .filter((g) => g.teams.some((t) => ids.has(t.id)))
      .map((g) => g.label),
  );
  const theirs = games.filter((g) => mineGroups.has(g.group));
  const mine = theirs.length > 0;
  // The best few (strong and close), then by time.
  const list = [...(mine ? theirs : games)]
    .sort((x, y) => draw(y) - draw(x))
    .slice(0, TOP)
    .sort((x, y) => (x.starts ?? "99").localeCompare(y.starts ?? "99"));
  const when =
    day.date === today
      ? "Today"
      : new Date(`${day.date}T12:00:00Z`).toLocaleDateString("en-US", {
          timeZone: "UTC",
          weekday: "short",
          month: "short",
          day: "numeric",
        });
  // Why it's worth watching.
  const why = (g: PublicGame) => {
    const [a, b] = pair(g);
    if (a.w + b.w > 0 && a.l === 0 && b.l === 0 && a.w > 0 && b.w > 0)
      return "Unbeaten vs unbeaten";
    if (Math.abs(a.pi - b.pi) <= 25) return "Even match";
    if (Math.min(a.pi, b.pi) >= 550) return "Top teams";
    return null;
  };
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-xl font-black tracking-tight">🔥 Games to watch</h3>
        <span className="text-sm text-zinc-500">
          {when} · {mine ? "your teams' divisions" : "the best match-ups"}
        </span>
      </div>
      {!list.length ? (
        <p className="rounded-2xl bg-white px-4 py-6 text-center text-sm text-zinc-500 ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
          No games to watch yet.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:divide-white/5 dark:bg-zinc-950 dark:ring-white/10">
          {list.map((g, i) => {
            const [a, b] = pair(g);
            const w = why(g);
            return (
              <GamePeek
                key={i}
                g={g}
                className="flex items-center gap-3 px-3 py-2.5"
              >
                <span
                  className={`w-1 self-stretch rounded-full ${tint(g.group).bar}`}
                  aria-hidden
                />
                <span className="w-16 shrink-0">
                  <span className="block text-sm font-black text-scenic-navy tabular-nums dark:text-sky-300">
                    {clock(g.starts)}
                  </span>
                  {g.gym && (
                    <span className="block truncate text-[10px] text-zinc-500">
                      {g.gym}
                    </span>
                  )}
                </span>
                <span className="min-w-0 flex-1 text-sm">
                  <Side id={g.homeId} name={g.home} rec={`${a.w}–${a.l}`} />
                  <span className="flex items-baseline gap-1 text-zinc-600 dark:text-zinc-300">
                    <span className="text-[11px] text-zinc-400">vs</span>
                    <Side id={g.awayId} name={g.away} rec={`${b.w}–${b.l}`} />
                  </span>
                  {w && (
                    <span className="mt-0.5 inline-block rounded-full bg-orange-100 px-2 text-[10px] font-bold text-orange-700 dark:bg-orange-500/15 dark:text-orange-300">
                      🔥 {w}
                    </span>
                  )}
                </span>
                <GradeTag group={g.group} />
              </GamePeek>
            );
          })}
        </ul>
      )}
    </section>
  );
}
