"use client";

// Preview D's Season view (Earl, Dec 7: "Season should be unique information"): what Boys and Girls don't show.
// - PowerLeaders: the top 5 Boys and Girls teams by Power Index.
// - Competitiveness: how close the games are (all, COMP, REC; each grade by its average margin).
// - ClubTable: clubs with more than 10 teams, by name (teams, record, win share, points a game), each opening to its
//   Boys COMP / REC and Girls COMP / REC.
import type { PublicDay, PublicGame, PublicGroup } from "@/lib/public-league";
import { GradeTag } from "./GenderView";
import TeamLink from "./TeamLink";
import { MineStar } from "./mine";
import { ranked } from "./parts";

const scored = (days: PublicDay[]) =>
  days.flatMap((d) =>
    d.games
      .filter(
        (g) =>
          g.final &&
          !g.final.forfeit &&
          g.final.home !== null &&
          g.final.away !== null,
      )
      .map((g) => ({ g, date: d.date })),
  );

function Title({
  emoji,
  title,
  note,
}: {
  emoji: string;
  title: string;
  note?: string;
}) {
  return (
    <h3 className="mb-3 flex items-baseline gap-2 px-1">
      <span aria-hidden>{emoji}</span>
      <span className="text-xl font-black tracking-tight">{title}</span>
      {note && <span className="text-sm text-zinc-500">{note}</span>}
    </h3>
  );
}

export function PowerLeaders({ groups }: { groups: PublicGroup[] }) {
  const teams = groups.flatMap((g) =>
    g.teams.map((t) => ({ ...t, group: g.label })),
  );
  const side = (gender: "Boys" | "Girls") =>
    ranked(teams.filter((t) => t.group.includes(gender) && t.w + t.l > 0))
      .sort((a, b) => b.pi - a.pi)
      .slice(0, 5);
  return (
    <section>
      <Title emoji="⚡" title="Power Index leaders" note="all grades" />
      <div className="grid gap-3 lg:grid-cols-2">
        {(["Boys", "Girls"] as const).map((gender) => (
          <div
            key={gender}
            className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10"
          >
            <p
              className={`px-3 py-2 text-sm font-black tracking-wide text-white uppercase ${gender === "Boys" ? "bg-sky-600" : "bg-pink-500"}`}
            >
              {gender}
            </p>
            <ol className="divide-y divide-zinc-100 dark:divide-white/5">
              {side(gender).map((t, i) => (
                <li
                  key={t.id}
                  className="flex items-center gap-2.5 px-3 py-2 text-sm"
                >
                  <span
                    className={`grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-black ${["bg-amber-400", "bg-zinc-300", "bg-orange-300"][i] ?? "bg-zinc-100 dark:bg-white/10"} text-black`}
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center">
                      <TeamLink
                        id={t.id}
                        name={t.name}
                        className="truncate font-semibold"
                      />
                      <MineStar id={t.id} />
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500">
                      <GradeTag group={t.group} />
                      {t.w}–{t.l}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-lg leading-none font-black tabular-nums">
                      {t.pi}
                    </span>
                    <span className="text-[10px] font-bold tracking-wider text-zinc-500 uppercase">
                      PI
                    </span>
                  </span>
                </li>
              ))}
              {!side(gender).length && (
                <li className="px-3 py-4 text-sm text-zinc-500">
                  No games yet.
                </li>
              )}
            </ol>
          </div>
        ))}
      </div>
    </section>
  );
}

// How close the games are (Earl, Dec 7: "better metrics"): for all games, COMP and REC, the average winning margin, the
// share decided by 10 or fewer, the share by 20 or more, and forfeits; then each grade by its average margin (closest
// first), a bar each.
export function Competitiveness({
  days,
  groups,
}: {
  days: PublicDay[];
  groups: PublicGroup[];
}) {
  const finals = days.flatMap((d) => d.games.filter((g) => g.final));
  const games = scored(days).map((x) => x.g);
  if (!finals.length) return null;
  const margin = (g: PublicGame) => Math.abs(g.final!.home! - g.final!.away!);
  const stats = (list: PublicGame[], all: PublicGame[]) => ({
    n: list.length,
    avg: list.length
      ? list.reduce((t, g) => t + margin(g), 0) / list.length
      : 0,
    close: list.length
      ? Math.round(
          (list.filter((g) => margin(g) <= 10).length / list.length) * 100,
        )
      : 0,
    blow: list.length
      ? Math.round(
          (list.filter((g) => margin(g) >= 20).length / list.length) * 100,
        )
      : 0,
    forfeits: all.filter((g) => g.final!.forfeit).length,
  });
  const tone = (avg: number) =>
    avg <= 10 ? "bg-emerald-500" : avg < 20 ? "bg-amber-400" : "bg-red-500";
  const most = Math.max(
    ...groups.map(
      (g) =>
        stats(
          games.filter((x) => x.group === g.label),
          [],
        ).avg,
    ),
    1,
  );
  // Boys COMP, Boys REC, Girls COMP, Girls REC (Coed grades in both Boys and Girls), each opening to its grades.
  const buckets = (["Boys", "Girls"] as const)
    .flatMap((gender) =>
      ["COMP", "REC"].map((level) => {
        const labels = groups
          .filter(
            (g) =>
              g.level === level &&
              (g.label.includes(gender) || g.label.includes("Coed")),
          )
          .map((g) => g.label);
        const coed = labels.filter((l) => l.includes("Coed"));
        const ordered = [...coed, ...labels.filter((l) => !l.includes("Coed"))];
        const grades = ordered
          .map((label) => ({
            label,
            s: stats(
              games.filter((x) => x.group === label),
              [],
            ),
          }))
          .filter((x) => x.s.n)
          .sort((a, b) => a.s.avg - b.s.avg);
        return {
          label: `${gender} ${level}`,
          gender,
          s: stats(
            games.filter((g) => ordered.includes(g.group)),
            finals.filter((g) => ordered.includes(g.group)),
          ),
          grades,
        };
      }),
    )
    .filter((b) => b.s.n);
  const all = stats(games, finals);
  const cols =
    "grid grid-cols-[minmax(0,1fr)_repeat(4,3.5rem)] items-center gap-x-1 text-right tabular-nums";
  const nums = (x: ReturnType<typeof stats>) => (
    <>
      <span className="text-lg font-black">{x.avg.toFixed(1)}</span>
      <span className="font-bold text-emerald-600">{x.close}%</span>
      <span className="font-bold text-red-600">{x.blow}%</span>
      <span className="text-zinc-500">{x.forfeits}</span>
    </>
  );
  return (
    <section>
      <Title
        emoji="⚖️"
        title="How close are the games?"
        note={`${games.length} scored`}
      />
      <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
        <div
          className={`${cols} border-b border-zinc-100 px-3 py-2 text-[10px] font-bold tracking-wider text-zinc-500 uppercase dark:border-white/5`}
        >
          <span />
          <span>Avg margin</span>
          <span>By 10 or less</span>
          <span>By 20+</span>
          <span>Forfeits</span>
        </div>
        <div
          className={`${cols} border-b border-zinc-100 bg-zinc-50 px-3 py-2.5 dark:border-white/5 dark:bg-white/5`}
        >
          <span className="text-left font-black">All games</span>
          {nums(all)}
        </div>
        {buckets.map((b) => (
          <details
            key={b.label}
            className="group border-b border-zinc-100 last:border-0 dark:border-white/5"
          >
            <summary
              className={`${cols} cursor-pointer list-none px-3 py-2.5 [&::-webkit-details-marker]:hidden`}
            >
              <span className="flex min-w-0 items-center gap-1.5 text-left font-bold">
                <span
                  className={`size-2.5 shrink-0 rounded-full ${b.gender === "Boys" ? "bg-sky-500" : "bg-pink-500"}`}
                  aria-hidden
                />
                <span className="truncate">{b.label}</span>
                <span className="text-xs font-normal text-zinc-400 transition group-open:rotate-90">
                  ›
                </span>
              </span>
              {nums(b.s)}
            </summary>
            <ol className="space-y-1.5 bg-zinc-50 px-3 py-2.5 dark:bg-white/5">
              {b.grades.map((x) => (
                <li key={x.label} className="flex items-center gap-2 text-sm">
                  <span className="w-24 shrink-0">
                    <GradeTag group={x.label} />
                  </span>
                  <span className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
                    <span
                      className={`block h-full rounded-full ${tone(x.s.avg)}`}
                      style={{
                        width: `${Math.max(4, Math.round((x.s.avg / most) * 100))}%`,
                      }}
                    />
                  </span>
                  <span className="w-28 shrink-0 text-right text-xs tabular-nums">
                    <span className="font-bold">{x.s.avg.toFixed(1)}</span>{" "}
                    <span className="text-zinc-500">avg · {x.s.n} games</span>
                  </span>
                </li>
              ))}
            </ol>
          </details>
        ))}
      </div>
      <p className="mt-2 px-1 text-[11px] text-zinc-500">
        Avg margin: points between winner and loser. Tap a group for its grades,
        closest first: green 10 or less, yellow under 20, red 20 or more.
      </p>
    </section>
  );
}

// Clubs (Earl, Dec 7): the organizations with more than 10 teams in the League, by name, COMP and REC each its own table:
// teams, combined record, win share, points for and against a game; best win share first.
const MIN_TEAMS = 11;
type Club = {
  name: string;
  teams: number;
  w: number;
  l: number;
  pf: number;
  pa: number;
  n: number;
};
export function ClubTable({
  days,
  groups,
  names,
}: {
  days: PublicDay[];
  groups: PublicGroup[];
  names: Record<string, string>;
}) {
  // Not a club: "Solo" teams, and FastBreak (the outside teams the FastBreak sync added, under one name).
  const clubOf = (id: string, tag: string) => {
    const c = tag && tag !== "Solo" ? (names[id] ?? tag) : null;
    return c && !/^fast ?break$/i.test(c) ? c : null;
  };
  const size = new Map<string, number>();
  for (const g of groups)
    for (const t of g.teams) {
      const c = clubOf(t.id, t.tag);
      if (c) size.set(c, (size.get(c) ?? 0) + 1);
    }
  const big = new Set(
    [...size].filter(([, n]) => n >= MIN_TEAMS).map(([c]) => c),
  );
  const games = scored(days).map((x) => x.g);
  const table = (fits: (label: string) => boolean) => {
    const lgroups = groups.filter((g) => fits(g.label));
    const byTeam = new Map<string, string>();
    const clubs = new Map<string, Club>();
    for (const g of lgroups)
      for (const t of g.teams) {
        const c = clubOf(t.id, t.tag);
        if (!c || !big.has(c)) continue;
        byTeam.set(t.id, c);
        const x = clubs.get(c) ?? {
          name: c,
          teams: 0,
          w: 0,
          l: 0,
          pf: 0,
          pa: 0,
          n: 0,
        };
        x.teams += 1;
        x.w += t.w;
        x.l += t.l;
        clubs.set(c, x);
      }
    for (const g of games)
      for (const [id, pf, pa] of [
        [g.homeId, g.final!.home!, g.final!.away!],
        [g.awayId, g.final!.away!, g.final!.home!],
      ] as const) {
        const x = id ? clubs.get(byTeam.get(id) ?? "") : undefined;
        if (!x) continue;
        x.pf += pf;
        x.pa += pa;
        x.n += 1;
      }
    const pct = (c: Club) => (c.w + c.l ? c.w / (c.w + c.l) : -1);
    return [...clubs.values()].sort(
      (a, b) => pct(b) - pct(a) || b.teams - a.teams,
    );
  };
  // Each club over all its teams; tapped, its Boys COMP, Boys REC, Girls COMP and Girls REC (Coed grades in both).
  const of = (gender: string, level: string) => (label: string) =>
    label.endsWith(level) && (label.includes(gender) || label.includes("Coed"));
  const parts = (["Boys", "Girls"] as const).flatMap((gender) =>
    ["COMP", "REC"].map((level) => ({
      label: `${gender} ${level}`,
      dot: gender === "Boys" ? "bg-sky-500" : "bg-pink-500",
      list: table(of(gender, level)),
    })),
  );
  const clubs = table(() => true);
  if (!clubs.length) return null;
  const cols =
    "grid grid-cols-[minmax(0,1fr)_2.75rem_3.25rem_3.5rem_3rem_3rem] items-center gap-x-1 text-right tabular-nums";
  const pctOf = (c: Club) =>
    c.w + c.l ? Math.round((c.w / (c.w + c.l)) * 100) : null;
  const nums = (c: Club) => {
    const pct = pctOf(c);
    return (
      <>
        <span>{c.teams}</span>
        <span className="font-semibold">
          {c.w}–{c.l}
        </span>
        <span>
          {pct === null ? (
            <span className="text-zinc-400">–</span>
          ) : (
            <span
              className={`rounded-md px-1.5 py-0.5 text-xs font-bold ${pct >= 60 ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200" : pct <= 40 ? "bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200" : "bg-zinc-100 dark:bg-white/10"}`}
            >
              {pct}%
            </span>
          )}
        </span>
        <span className="text-zinc-600 dark:text-zinc-300">
          {c.n ? (c.pf / c.n).toFixed(1) : "–"}
        </span>
        <span className="text-zinc-600 dark:text-zinc-300">
          {c.n ? (c.pa / c.n).toFixed(1) : "–"}
        </span>
      </>
    );
  };
  return (
    <section>
      <Title
        emoji="🏛️"
        title="Clubs"
        note={`${big.size} with more than 10 teams`}
      />
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
        <div className="min-w-[22rem]">
          <div
            className={`${cols} border-b border-zinc-100 px-3 py-2 text-[10px] font-bold tracking-wider text-zinc-500 uppercase dark:border-white/5`}
          >
            <span className="text-left">Club</span>
            <span>Teams</span>
            <span>W–L</span>
            <span>Win %</span>
            <span title="Points for a game">PF/G</span>
            <span title="Points against a game">PA/G</span>
          </div>
          {clubs.map((c) => (
            <details
              key={c.name}
              className="group border-b border-zinc-100 last:border-0 dark:border-white/5"
            >
              <summary
                className={`${cols} cursor-pointer list-none px-3 py-2.5 text-sm [&::-webkit-details-marker]:hidden`}
              >
                <span className="flex min-w-0 items-center gap-1.5 text-left font-bold">
                  <span className="truncate">{c.name}</span>
                  <span className="text-xs font-normal text-zinc-400 transition group-open:rotate-90">
                    ›
                  </span>
                </span>
                {nums(c)}
              </summary>
              <div className="bg-zinc-50 py-1 dark:bg-white/5">
                {parts.map((p) => {
                  const x = p.list.find((y) => y.name === c.name);
                  return x ? (
                    <div
                      key={p.label}
                      className={`${cols} px-3 py-1.5 text-sm`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5 pl-2 text-left text-zinc-700 dark:text-zinc-300">
                        <span
                          className={`size-2 shrink-0 rounded-full ${p.dot}`}
                          aria-hidden
                        />
                        <span className="truncate">{p.label}</span>
                      </span>
                      {nums(x)}
                    </div>
                  ) : null;
                })}
              </div>
            </details>
          ))}
        </div>
      </div>
      <p className="mt-2 px-1 text-[11px] text-zinc-500">
        Tap a club for its Boys and Girls, COMP and REC. PF/G and PA/G: points
        scored and allowed a game.
      </p>
    </section>
  );
}
