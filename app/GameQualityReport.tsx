import { BLOWOUT, CLOSE, type QDay, type Stats } from "@/lib/game-quality";
import SubCard from "./SubCard";

// 📊 Game quality by week (lib/game-quality.ts): a card a Game Day, newest first (the latest open): how close its games
// were, REC and COMP apart, how fair its matchups looked going in and how often the favorite won; inside, each grade and
// the biggest blowouts, each closed until tapped.
const long = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const pct = (n: number, of: number) => (of ? `${Math.round((n * 100) / of)}%` : "—");

function Line({ label, s }: { label: string; s: Stats }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-2">
      <span className="font-medium">{label}</span>
      <span className="text-xs tabular-nums text-zinc-600 dark:text-zinc-300">
        {s.games} games · avg {s.avgMargin ?? "—"} (middle {s.midMargin ?? "—"}) ·{" "}
        <span className="text-emerald-700 dark:text-emerald-400">{pct(s.close, s.games)} close</span> ·{" "}
        <span className={s.blowouts ? "text-red-700 dark:text-red-300" : ""}>{pct(s.blowouts, s.games)} blowouts</span>
        {s.forfeits > 0 && ` · ${s.forfeits} forfeit${s.forfeits === 1 ? "" : "s"}`}
      </span>
    </li>
  );
}

function Day({ d }: { d: QDay }) {
  const f = d.fair;
  const made = f ? f.even + f.lopsided + f.mismatch : 0;
  return (
    <div className="space-y-3 text-sm">
      <ul className="space-y-1">
        <Line label="All games" s={d.all} />
        {d.levels.map((l) => (
          <Line key={l.level} label={l.level} s={l.stats} />
        ))}
      </ul>
      <div>
        <p className="font-semibold">Matchups going in</p>
        {f ? (
          <p className="text-xs text-zinc-600 dark:text-zinc-300">
            <span className="text-emerald-700 dark:text-emerald-400">{f.even} even</span> ·{" "}
            <span className="text-amber-700 dark:text-amber-300">{f.lopsided} lopsided</span> ·{" "}
            <span className="text-red-700 dark:text-red-300">{f.mismatch} mismatch{f.mismatch === 1 ? "" : "es"}</span> ({pct(f.even, made)} even) · the
            favorite won {f.favoriteWon} of {f.called} ({pct(f.favoriteWon, f.called)})
          </p>
        ) : (
          <p className="text-xs text-zinc-500">The first Game Day: no Power Index yet, so every game started even.</p>
        )}
      </div>
      <details className="group">
        <summary className="cursor-pointer list-none text-xs font-medium text-thunder-blue dark:text-blue-400 [&::-webkit-details-marker]:hidden">
          <span className="mr-1 inline-block transition group-open:rotate-90">›</span>By grade ({d.grades.length})
        </summary>
        <ul className="mt-1 space-y-1">
          {d.grades.map((g) => (
            <Line key={g.group} label={g.group} s={g.stats} />
          ))}
        </ul>
      </details>
      {d.blowouts.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer list-none text-xs font-medium text-thunder-blue dark:text-blue-400 [&::-webkit-details-marker]:hidden">
            <span className="mr-1 inline-block transition group-open:rotate-90">›</span>Biggest blowouts ({d.blowouts.length}
            {d.all.blowouts > d.blowouts.length ? ` of ${d.all.blowouts}` : ""})
          </summary>
          <ul className="mt-1 space-y-1 text-xs">
            {d.blowouts.map((b, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span className="min-w-0">
                  <span className="font-medium">{b.winner}</span> over {b.loser} <span className="text-zinc-400">· {b.group}</span>
                </span>
                <span className="shrink-0 tabular-nums">
                  {b.score} (+{b.margin}){b.odds !== null && <span className="text-zinc-400"> · was {b.odds}%</span>}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function GameQualityReport({ programs }: { programs: { program: string; days: QDay[] }[] }) {
  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">
        Each Game Day&apos;s games: average and middle winning margin, close games (by {CLOSE} or fewer) and blowouts (by {BLOWOUT} or more), then how fair
        the matchups looked going in (odds from the Power Index of the games before that day: even, the favorite 65% or less; lopsided, up to 80%; a
        mismatch, more) and how often the favorite won.
      </p>
      {programs.map((p) => (
        <div key={p.program} className="space-y-2">
          {programs.length > 1 && <p className="font-semibold">{p.program}</p>}
          {p.days.map((d, i) => (
            <SubCard
              key={d.day}
              title={long(d.day)}
              count={`avg ${d.all.avgMargin ?? "—"} · ${pct(d.all.close, d.all.games)} close · ${pct(d.all.blowouts, d.all.games)} blowouts`}
              open={i === 0}
            >
              <Day d={d} />
            </SubCard>
          ))}
        </div>
      ))}
    </div>
  );
}
