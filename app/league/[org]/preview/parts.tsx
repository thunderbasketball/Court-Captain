// Shared pieces for the League page previews (Dec 7: alternatives to pick from; the real public page is unchanged).
import type { PublicDay, PublicGame, PublicLeague } from "@/lib/public-league";
import { timeLabel } from "@/lib/time";
import { FollowStar } from "../../../FollowTeams";
import TeamLink from "./TeamLink";

// A grade label's place ("Pre-K Coed", "K Boys", "3rd Girls REC"): Pre-K, K, 1st, 2nd… (unknown last).
export const gradeRank = (label: string) => {
  const m = /^(Pre-?K|K|(\d+))/i.exec(label.trim());
  return !m ? 99 : m[2] ? Number(m[2]) : /^pre/i.test(m[1]) ? -1 : 0;
};
// Teams by grade, then name (Earl, Dec 8: My teams and At a Glance's cards).
export const byGrade = <T extends { group: string; name: string }>(
  a: T,
  b: T,
) => gradeRank(a.group) - gradeRank(b.group) || a.name.localeCompare(b.name);

// Boys blue, Girls pink (Coed lime), by the grade's label ("3rd Boys REC").
export const tint = (label: string) =>
  label.includes("Girls")
    ? {
        chip: "bg-pink-100 text-pink-900 ring-pink-300 dark:bg-pink-500/20 dark:text-pink-100",
        bar: "bg-pink-500",
        soft: "bg-pink-50 dark:bg-pink-500/10",
      }
    : label.includes("Coed")
      ? {
          chip: "bg-lime-100 text-lime-900 ring-lime-300 dark:bg-lime-500/20 dark:text-lime-100",
          bar: "bg-lime-500",
          soft: "bg-lime-50 dark:bg-lime-500/10",
        }
      : {
          chip: "bg-sky-100 text-sky-900 ring-sky-300 dark:bg-sky-500/20 dark:text-sky-100",
          bar: "bg-sky-500",
          soft: "bg-sky-50 dark:bg-sky-500/10",
        };

export type FinderGame = {
  day: string;
  starts: string | null;
  gym: string | null;
  map: string | null;
  note?: string[] | null;
  opponent: string;
  opponentId: string | null;
  home: boolean;
  result: string | null;
};
export type FinderTeam = {
  id: string;
  name: string;
  group: string;
  w: number;
  l: number;
  pi: number;
  place: number;
  of: number;
  games: FinderGame[];
};

export const dayLabel = (d: string, long = false) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: long ? "long" : "short",
    month: long ? "long" : "short",
    day: "numeric",
  });

export const clock = (t: string | null) => (t ? timeLabel(t) : "Time TBD");

// Standings order: most wins, then fewest losses, then Power Index.
export const ranked = <
  T extends { w: number; l: number; pi: number; name: string },
>(
  teams: T[],
) =>
  [...teams].sort(
    (a, b) =>
      b.w - a.w || a.l - b.l || b.pi - a.pi || a.name.localeCompare(b.name),
  );

// The next Game Day with games (today or later), and the last one played (before today, with a score).
export function pickDays(schedule: PublicDay[] | null, today: string) {
  const days = schedule ?? [];
  const next = days.find((d) => d.date >= today && d.games.length) ?? null;
  const last =
    [...days]
      .reverse()
      .find((d) => d.date < today && d.games.some((g) => g.final)) ?? null;
  return { next, last };
}

// A final: "24–4", or who won by forfeit.
export function score(g: PublicGame) {
  const f = g.final;
  if (!f) return null;
  if (f.forfeit)
    return {
      text: "Forfeit",
      homeWon: f.forfeit === "away",
      awayWon: f.forfeit === "home",
    };
  if (f.home === null || f.away === null) return null;
  return {
    text: `${f.home}–${f.away}`,
    homeWon: f.home > f.away,
    awayWon: f.away > f.home,
  };
}

// Points for and against each team, from the scored finals (a forfeit counts in the record, not in points).
export type TeamPoints = Record<string, { pf: number; pa: number }>;
export function teamPoints(days: PublicDay[] | null): TeamPoints {
  const out: TeamPoints = {};
  for (const d of days ?? [])
    for (const g of d.games) {
      const f = g.final;
      if (!f || f.forfeit || f.home === null || f.away === null) continue;
      if (g.homeId) {
        const t = (out[g.homeId] ??= { pf: 0, pa: 0 });
        t.pf += f.home;
        t.pa += f.away;
      }
      if (g.awayId) {
        const t = (out[g.awayId] ??= { pf: 0, pa: 0 });
        t.pf += f.away;
        t.pa += f.home;
      }
    }
  return out;
}

type Row = { id: string; name: string; w: number; l: number; pi: number };

// Standings for one grade: place, team, W–L, Power Index, and (with `points`) points for, against and the difference.
export function Standings({
  group,
  follow,
  points,
}: {
  group: { teams: Row[] };
  follow?: string;
  points?: TeamPoints;
}) {
  const rows = ranked(group.teams);
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-[11px] tracking-wide text-zinc-500 uppercase">
          <th className="w-8 py-1 font-medium">#</th>
          <th className="py-1 font-medium">Team</th>
          <th className="w-12 py-1 text-right font-medium">W–L</th>
          <th
            className="w-12 py-1 text-right font-medium"
            title="Power Index (0–1000), from this season's scores"
          >
            PI
          </th>
          {points && (
            <>
              <th
                className="w-11 py-1 text-right font-medium"
                title="Points for"
              >
                PF
              </th>
              <th
                className="w-11 py-1 text-right font-medium"
                title="Points against"
              >
                PA
              </th>
              <th
                className="w-12 py-1 text-right font-medium"
                title="Point difference"
              >
                +/−
              </th>
            </>
          )}
        </tr>
      </thead>
      <tbody className="divide-y divide-zinc-100 dark:divide-white/5">
        {rows.map((t, i) => {
          const p = points?.[t.id] ?? { pf: 0, pa: 0 };
          const d = p.pf - p.pa;
          return (
            <tr key={t.id}>
              <td className="py-1.5 text-zinc-500 tabular-nums">{i + 1}</td>
              <td className="py-1.5 pr-2">
                <span className="flex items-center gap-1">
                  <TeamLink id={t.id} name={t.name} className="font-medium" />
                  {follow && (
                    <FollowStar org={follow} id={t.id} name={t.name} />
                  )}
                </span>
              </td>
              <td className="py-1.5 text-right tabular-nums">
                {t.w}–{t.l}
              </td>
              <td className="py-1.5 text-right text-zinc-500 tabular-nums">
                {t.pi}
              </td>
              {points && (
                <>
                  <td className="py-1.5 text-right text-zinc-500 tabular-nums">
                    {p.pf}
                  </td>
                  <td className="py-1.5 text-right text-zinc-500 tabular-nums">
                    {p.pa}
                  </td>
                  <td className="py-1.5 text-right text-zinc-500 tabular-nums">
                    {d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "0"}
                  </td>
                </>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// Every team with its place in its grade and its games (published ones), for the search.
export function teamCards(league: PublicLeague): FinderTeam[] {
  const days = league.schedule ?? [];
  return league.groups.flatMap((g) =>
    ranked(g.teams).map((t, i) => ({
      id: t.id,
      name: t.name,
      group: g.label,
      w: t.w,
      l: t.l,
      pi: t.pi,
      place: i + 1,
      of: g.teams.length,
      games: days.flatMap((d) =>
        d.games
          .filter((x) => x.homeId === t.id || x.awayId === t.id)
          .map((x) => {
            const home = x.homeId === t.id;
            const s = score(x);
            const won = s && (home ? s.homeWon : s.awayWon);
            const lost = s && (home ? s.awayWon : s.homeWon);
            const pts =
              x.final && x.final.home !== null && x.final.away !== null
                ? home
                  ? `${x.final.home}–${x.final.away}`
                  : `${x.final.away}–${x.final.home}`
                : "";
            return {
              day: d.date,
              starts: x.starts,
              gym: x.gym,
              map: x.map,
              note: x.note ?? null,
              opponent: home ? x.away : x.home,
              opponentId: home ? x.awayId : x.homeId,
              home,
              result: s
                ? `${won ? "W" : lost ? "L" : "T"} ${x.final?.forfeit ? "(forfeit)" : pts}`.trim()
                : null,
            };
          }),
      ),
    })),
  );
}
