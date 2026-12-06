import type { Bucket, CoachHabit, Facility, GameLine, HostReview, OfficialLine, Review, Sure, UnratedTeam } from "@/lib/official-review";
import SubCard from "./SubCard";
import GymScope from "./GymScope";

// Scenic City Home's Officiating Review (lib/official-review.ts; Earl only while the data is checked): a few numbers on
// top, then cards that open in place: Fair Whistle Score, Both Benches, Needs a look, Crew Chemistry, Where it slips.
// Coaches stay anonymous everywhere but Coach Habits (Earl's only): each coach's averages, never a game's vote.
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const tone = (n: number) => (n >= 4 ? "text-emerald-700 dark:text-emerald-400" : n >= 3 ? "text-zinc-800 dark:text-zinc-100" : "text-red-700 dark:text-red-400");
const barTone = (n: number) => (n >= 4 ? "bg-emerald-500" : n >= 3 ? "bg-amber-400" : "bg-red-500");
const SURE: Record<Sure, [string, string]> = {
  high: ["🟢", "8+ votes: a solid read"],
  some: ["🟡", "4-7 votes: getting there"],
  low: ["⚪", "under 4 votes: early"],
};
const KIND: Record<GameLine["kind"], string> = { unhappy: "😠 Both unhappy", split: "↔️ Split", happy: "😀 Both happy", mixed: "😐 Mixed" };

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg bg-zinc-50 px-3 py-2 ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
      <p className="text-[11px] font-medium tracking-wide text-zinc-500 uppercase">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      {note && <p className="text-[11px] text-zinc-500">{note}</p>}
    </div>
  );
}

// A 1-5 bar (the scale starts at 1).
function Bar({ value }: { value: number }) {
  return (
    <span className="block h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10">
      <span className={`block h-full rounded-full ${barTone(value)}`} style={{ width: `${Math.max(4, ((value - 1) / 4) * 100)}%` }} />
    </span>
  );
}

// Each Game Day's average as a small column (only once there are two or more days).
function Trend({ points }: { points: OfficialLine["trend"] }) {
  if (points.length < 2) return null;
  return (
    <span className="flex h-6 items-end gap-0.5" title={points.map((p) => `${day(p.day)}: ${p.avg.toFixed(1)} (${p.n})`).join(" · ")}>
      {points.map((p) => (
        <span key={p.day} className={`w-1.5 rounded-sm ${barTone(p.avg)}`} style={{ height: `${Math.max(15, ((p.avg - 1) / 4) * 100)}%` }} />
      ))}
    </span>
  );
}

function GameRow({ g }: { g: GameLine }) {
  return (
    <li className="flex items-baseline justify-between gap-2 text-xs">
      <span className="min-w-0">
        {day(g.day)} · {g.officials.join(" & ") || "No officials listed"}
      </span>
      <span className="shrink-0 tabular-nums">
        {g.ratings.join(" + ")} · {KIND[g.kind]}
      </span>
    </li>
  );
}

function Buckets({ list }: { list: Bucket[] }) {
  return (
    <ul className="space-y-1">
      {list.map((b) => (
        <li key={b.label} className="grid grid-cols-[9rem_1fr_3.5rem] items-center gap-2 text-sm">
          <span className="truncate">{b.label}</span>
          <Bar value={b.avg} />
          <span className={`text-right tabular-nums ${tone(b.avg)}`}>
            {b.avg.toFixed(2)} <span className="text-[10px] text-zinc-500">({b.n})</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

// note: who sees it (Earl's own; an officials group's: its officials only).
export default function OfficialReview({
  r,
  note = "Only you see this while the data is checked. Coaches are named only in Coach Habits (their averages, never what they gave a game).",
  unrated,
}: {
  r: Review;
  note?: string;
  unrated?: UnratedTeam[] | null; // Scenic City's review: teams whose Head Coach hasn't rated a played game
}) {
  if (!r.votes) return <p className="text-sm text-zinc-500">No ratings yet: Head Coaches rate each game&apos;s officiating after they play.</p>;
  const bench = r.slips.find((s) => s.title === "Winning or losing bench")?.buckets ?? [];
  const won = bench.find((b) => b.label === "Winning bench");
  const lost = bench.find((b) => b.label === "Losing bench");
  const b = r.benches;
  const paired = b.unhappy + b.split + b.happy + b.mixed;
  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">{note}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="Votes" value={String(r.votes)} note={`${r.games} games`} />
        <Tile label="League average" value={r.average.toFixed(2)} note="out of 5" />
        <Tile label="Officials rated" value={String(r.officials.length)} />
        <Tile
          label="Sore-loser gap"
          value={won && lost ? (won.avg - lost.avg >= 0 ? "+" : "") + (won.avg - lost.avg).toFixed(2) : "—"}
          note={won && lost ? "winning bench less losing" : "once scores are in"}
        />
      </div>

      <SubCard title="Fair Whistle Score" count={r.officials.length} open>
        <p className="mb-2 text-xs text-zinc-500">
          Each vote is measured against that coach&apos;s own habit (a tough grader&apos;s 3 counts like an easy grader&apos;s 4), then pulled toward the League
          average until an official has enough votes. {SURE.high[0]} {SURE.high[1]} · {SURE.some[0]} {SURE.some[1]} · {SURE.low[0]} {SURE.low[1]}.
        </p>
        <ol className="space-y-1.5">
          {r.officials.map((o, i) => (
            <li key={o.id} className="rounded-lg bg-zinc-50 px-3 py-2 ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
              <div className="flex items-center gap-3">
                <span className="w-5 shrink-0 text-right text-xs text-zinc-400 tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{o.name}</span>
                  {o.level && <span className="text-xs text-zinc-500"> · {o.level}</span>}
                  <span className="block text-[11px] text-zinc-500">
                    {o.games} game{o.games === 1 ? "" : "s"} · plain average {o.raw.toFixed(2)}
                    {o.losers && ` · losing bench ${o.losers.avg.toFixed(1)} (${o.losers.n})`}
                    {o.benches.unhappy > 0 && ` · 😠 ${o.benches.unhappy}`}
                    {o.benches.happy > 0 && ` · 😀 ${o.benches.happy}`}
                  </span>
                </span>
                <Trend points={o.trend} />
                <span className="shrink-0 text-right">
                  <span className={`text-lg font-semibold tabular-nums ${tone(o.fair)}`}>{o.fair.toFixed(2)}</span>
                  <span className="ml-1" title={SURE[o.sure][1]}>
                    {SURE[o.sure][0]}
                  </span>
                </span>
              </div>
            </li>
          ))}
        </ol>
      </SubCard>

      <SubCard title="Facilities" count={`${r.facilities.length} gyms`}>
        <Facilities list={r.facilities} average={r.average} />
      </SubCard>

      <SubCard title="Both Benches" count={`${paired} of ${r.games} games with both votes`}>
        <p className="mb-2 text-xs text-zinc-500">
          Each game has two votes, one from each Head Coach. Both unhappy is the strongest warning; a split (3 or more apart) is often one bench&apos;s frustration.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <Tile label="😠 Both unhappy" value={String(b.unhappy)} note="both 1-2" />
          <Tile label="↔️ Split" value={String(b.split)} note="3+ apart" />
          <Tile label="😐 Mixed" value={String(b.mixed)} />
          <Tile label="😀 Both happy" value={String(b.happy)} note="both 4-5" />
          <Tile label="One vote so far" value={String(b.single)} />
        </div>
      </SubCard>

      <SubCard title="Needs a look" count={r.needsLook.length || "nobody"} warn={r.needsLook.length > 0}>
        {r.needsLook.length ? (
          <ul className="space-y-2">
            {r.needsLook.map((n) => (
              <li key={n.id} className="rounded-lg bg-white p-2 ring-1 ring-amber-200 dark:bg-zinc-900 dark:ring-amber-500/30">
                <p className="font-semibold">{n.name}</p>
                <p className="text-xs text-amber-800 dark:text-amber-300">{n.why.join(" · ")}</p>
                <ul className="mt-1 space-y-0.5 text-zinc-600 dark:text-zinc-300">
                  {n.games.map((g) => (
                    <GameRow key={g.game} g={g} />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-500">Nobody yet. An official shows here after a game both benches rated 1-2, or a Fair Whistle Score under 3 over 3+ games.</p>
        )}
      </SubCard>

      <SubCard title="Crew Chemistry" count={r.crews.length ? `${r.crews.length} pairs` : "no pairs yet"}>
        <p className="mb-2 text-xs text-zinc-500">
          Pairs who worked games together: their games&apos; score against what each one&apos;s own Fair Whistle Score suggests. + works better together, − worse.
        </p>
        <ul className="space-y-1">
          {r.crews.map((c) => (
            <li key={`${c.a}|${c.b}`} className="flex items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0">
                {c.a} &amp; {c.b} <span className="text-xs text-zinc-500">· {c.games} game{c.games === 1 ? "" : "s"}</span>
              </span>
              <span
                className={`shrink-0 font-semibold tabular-nums ${c.lift >= 0.25 ? "text-emerald-700 dark:text-emerald-400" : c.lift <= -0.25 ? "text-red-700 dark:text-red-400" : "text-zinc-500"}`}
              >
                {c.lift >= 0 ? "+" : "−"}
                {Math.abs(c.lift).toFixed(2)}
              </span>
            </li>
          ))}
        </ul>
      </SubCard>

      <SubCard title="Where it slips" count={`${r.slips.length} views`}>
        <div className="space-y-3">
          {r.slips.map((s) => (
            <div key={s.title}>
              <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{s.title}</p>
              <Buckets list={s.buckets} />
            </div>
          ))}
          <p className="text-[11px] text-zinc-500">Each bar is the plain average (1-5) and how many votes. Level and game of the day count a vote once for each official on it.</p>
        </div>
      </SubCard>
      {r.coaches && <CoachHabits list={r.coaches} average={r.average} />}
      {unrated && <NotRated list={unrated} />}
    </div>
  );
}

// Coach Habits (Earl, Dec 6; Earl's review only): how each Head Coach typically rates, lowest average first: their average,
// how far from the League once few votes are pulled in, Tough, Typical or Easy grader, and how many of each 1-5.
const GRADE: Record<CoachHabit["grade"], [string, string]> = {
  Tough: ["🥶 Tough", "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-300"],
  Typical: ["Typical", "bg-zinc-50 text-zinc-600 ring-zinc-500/20 dark:bg-white/5 dark:text-zinc-300"],
  Easy: ["😊 Easy", "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300"],
  "Too few": ["Too few to tell", "bg-zinc-50 text-zinc-500 ring-zinc-500/10 dark:bg-white/5 dark:text-zinc-400"],
};
function CoachHabits({ list, average }: { list: CoachHabit[]; average: number }) {
  const count = (g: CoachHabit["grade"]) => list.filter((c) => c.grade === g).length;
  return (
    <SubCard title="Coach Habits" count={`${count("Tough")} tough · ${count("Typical")} typical · ${count("Easy")} easy`}>
      <p className="mb-2 text-xs text-zinc-500">
        How each Head Coach typically rates, lowest average first, against the League average ({average.toFixed(2)}). Tough or Easy: half a point or more from it, once a coach
        has 3+ votes (few votes count for less). The Fair Whistle Score already evens this out. Only you see this; it never shows what a coach gave a game
        or an official.
      </p>
      <ul className="divide-y divide-zinc-100 text-sm dark:divide-white/5">
        {list.map((c, i) => (
          <li key={`${c.name}-${i}`} className="flex items-center justify-between gap-2 py-1.5">
            <span className="min-w-0">
              <span className="block font-medium">{c.name}</span>
              <span className="block truncate text-xs text-zinc-500">
                {c.teams.join(", ") || "No team now"} · {c.votes} vote{c.votes === 1 ? "" : "s"} ·{" "}
                <span className="tabular-nums" title="How many of each: 1, 2, 3, 4, 5">
                  {c.spread.map((n, k) => `${k + 1}s ${n}`).join(" ")}
                </span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="text-right tabular-nums">
                <span className={`block font-semibold ${tone(c.avg)}`}>{c.avg.toFixed(2)}</span>
                <span className="block text-[11px] text-zinc-500">
                  {c.vsLeague >= 0 ? "+" : ""}
                  {c.vsLeague.toFixed(2)}
                </span>
              </span>
              <span className={`w-24 rounded-full px-2 py-0.5 text-center text-xs font-semibold ring-1 ${GRADE[c.grade][1]}`}>{GRADE[c.grade][0]}</span>
            </span>
          </li>
        ))}
      </ul>
    </SubCard>
  );
}

// Teams whose Head Coach hasn't rated a played game (Earl, Dec 6), by organization: whoever to nudge, never what anyone rated.
function NotRated({ list }: { list: UnratedTeam[] }) {
  const games = list.reduce((n, t) => n + t.days.length, 0);
  const orgs = [...new Set(list.map((t) => t.org))].sort((a, b) => a.localeCompare(b));
  const when = (days: string[]) => {
    const by = new Map<string, number>();
    for (const d of days) by.set(d, (by.get(d) ?? 0) + 1);
    return [...by].map(([d, n]) => `${day(d)}${n > 1 ? ` (${n} games)` : ""}`).join(", ");
  };
  return (
    <SubCard title="Not rated yet" count={list.length ? `${list.length} teams · ${games} games` : "everyone rated"} warn={list.length > 0}>
      <p className="mb-2 text-xs text-zinc-500">
        Teams whose Head Coach hasn&apos;t rated a game they played. The app asks them in a pop-up the next time they open it (games of the last 14 days).
      </p>
      <div className="space-y-2">
        {orgs.map((o) => {
          const teams = list.filter((t) => t.org === o);
          return (
            <SubCard key={o} title={o} count={teams.length}>
              <ul className="divide-y divide-zinc-100 text-sm dark:divide-white/5">
                {teams.map((t) => (
                  <li key={t.team} className="flex items-baseline justify-between gap-2 py-1.5">
                    <span className="min-w-0">
                      <span className="block font-medium">{t.team}</span>
                      <span className="block text-xs text-zinc-500">
                        {t.coach ?? "No Head Coach in the app"}
                        {t.cell && (
                          <>
                            {" · "}
                            <a href={`sms:${t.cell}`} className="text-thunder-blue hover:underline dark:text-blue-400">
                              Text
                            </a>
                          </>
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-xs text-zinc-500">{when(t.days)}</span>
                  </li>
                ))}
              </ul>
            </SubCard>
          );
        })}
      </div>
    </SubCard>
  );
}

// Each gym, best average first, a card each (the League's review, and a hosting site's own gyms).
function Facilities({ list, average, ours }: { list: Facility[]; average: number; ours?: string }) {
  return (
    <>
      <p className="mb-2 text-xs text-zinc-500">Each gym&apos;s games, best average first: against the League average, both-bench games, the time of day, and the officials who worked there.</p>
      <div className="space-y-2">
        {list.map((f) => (
          <SubCard
            key={f.name}
            title={ours && f.host === ours ? `${f.name} ⭐` : f.name}
            count={
              <>
                <span className={`font-semibold ${tone(f.avg)}`}>{f.avg.toFixed(2)}</span> · {f.games} game{f.games === 1 ? "" : "s"}
                {f.unhappy > 0 && " · 😠 " + f.unhappy}
              </>
            }
          >
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Tile label="Average" value={f.avg.toFixed(2)} note={`${f.votes} votes`} />
                <Tile label="vs League" value={(f.vsLeague >= 0 ? "+" : "−") + Math.abs(f.vsLeague).toFixed(2)} note={`League ${average.toFixed(2)}`} />
                <Tile label="😠 Both unhappy" value={String(f.unhappy)} />
                <Tile label="😀 Both happy" value={String(f.happy)} />
              </div>
              {f.times.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Time of day</p>
                  <Buckets list={f.times} />
                </div>
              )}
              <div>
                <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Officials who worked here</p>
                {f.officials.length ? (
                  <Buckets list={f.officials.map((o) => ({ label: o.name, avg: o.avg, n: o.n }))} />
                ) : (
                  <p className="text-sm text-zinc-500">No officials were listed on these games.</p>
                )}
              </div>
            </div>
          </SubCard>
        ))}
      </div>
    </>
  );
}

// A hosting site's Home (its Owners): how the officiating is rated at its own gyms, or every League gym (its own ⭐),
// against the whole League.
export function HostOfficialReview({ r }: { r: HostReview }) {
  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">
        After each game both Head Coaches rate the officiating 1 (worst) to 5 (best). Coaches are never named. League average {r.average.toFixed(2)}.
      </p>
      <GymScope
        ours={<Facilities list={r.facilities} average={r.average} />}
        all={<Facilities list={r.all} average={r.average} ours={r.facilities[0]?.host ?? undefined} />}
        counts={[r.facilities.length, r.all.length]}
      />
    </div>
  );
}
