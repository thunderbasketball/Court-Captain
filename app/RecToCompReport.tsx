import { BLOWOUT, BLOWOUTS, GAP, MARGIN, MIN_GAMES, type RecFlag } from "@/lib/rec-to-comp";

const day = (d: string | null) =>
  d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }) : "";
const head = "mt-2 font-semibold text-zinc-700 dark:text-zinc-200";
const row = "flex justify-between gap-2";

// The numbers behind a team's reasons (Earl, Dec 12), closed until tapped: its games and scores, who it plays next, the
// strongest REC teams in its grade and its grade's COMP teams (the middle one marked).
function SupportingInfo({ t }: { t: RecFlag }) {
  const s = t.support;
  return (
    <details className="group mt-1.5 text-xs">
      <summary className="cursor-pointer list-none font-medium text-thunder-blue dark:text-blue-400 [&::-webkit-details-marker]:hidden">
        <span className="mr-1 inline-block transition group-open:rotate-90">›</span>Supporting information
      </summary>
      <div className="mt-1 rounded-md bg-white p-2 ring-1 ring-zinc-950/5 dark:bg-zinc-900 dark:ring-white/10">
        <p className="font-semibold text-zinc-700 dark:text-zinc-200">Games played</p>
        <ul className="text-zinc-600 dark:text-zinc-300">
          {s.played.map((g, i) => (
            <li key={i} className={row}>
              <span className="min-w-0">
                {day(g.day)} vs {g.opponent} <span className="text-zinc-400">(PI {g.pi})</span>
              </span>
              <span className="shrink-0 tabular-nums">
                {g.forfeit ? (g.forfeit === "them" ? "W by forfeit" : "L by forfeit") : `${g.score} (${g.margin! > 0 ? "+" : ""}${g.margin})`}
              </span>
            </li>
          ))}
        </ul>
        <p className={head}>Coming up</p>
        {s.coming.length ? (
          <ul className="text-zinc-600 dark:text-zinc-300">
            {s.coming.map((g, i) => (
              <li key={i} className={row}>
                <span className="min-w-0">
                  {day(g.day)} vs {g.opponent} <span className="text-zinc-400">(PI {g.pi})</span>
                </span>
                <span className="shrink-0 tabular-nums">{g.gap} weaker</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-zinc-500">No games scheduled yet.</p>
        )}
        <p className={head}>Strongest other REC teams in {t.group}</p>
        {s.rivals.length ? (
          <ul className="text-zinc-600 dark:text-zinc-300">
            {s.rivals.map((r, i) => (
              <li key={i} className={row}>
                <span className="min-w-0">
                  {r.name} <span className="text-zinc-400">{r.record}</span>
                </span>
                <span className="shrink-0 tabular-nums">
                  PI {r.pi} <span className="text-zinc-400">({t.pi >= r.pi ? `${t.pi - r.pi} below` : `${r.pi - t.pi} above`})</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-zinc-500">No other REC team has played yet.</p>
        )}
        <p className={head}>{t.group} COMP teams</p>
        {s.comp.length ? (
          <ul className="text-zinc-600 dark:text-zinc-300">
            {s.comp.map((c, i) => (
              <li key={i} className={`${row} ${c.middle ? "font-semibold" : ""}`}>
                <span className="min-w-0">
                  {c.name} <span className="font-normal text-zinc-400">{c.record}</span>
                  {c.middle && <span className="font-normal text-zinc-400"> · middle</span>}
                </span>
                <span className="shrink-0 tabular-nums">PI {c.pi}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-zinc-500">No COMP teams with games.</p>
        )}
        <p className="mt-2 text-zinc-400">PI: Power Index, from every scored game. COMP counts as stronger in it, so compare a REC team&apos;s PI less that edge.</p>
      </div>
    </details>
  );
}

// 📈 REC teams that may belong in COMP (lib/rec-to-comp.ts): each League being played, its teams strongest first, each
// with its record, Power Index, average margin and why. A guide only: nothing moves a team.
export default function RecToCompReport({ programs }: { programs: { program: string; teams: RecFlag[] }[] }) {
  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs text-zinc-500">
        REC teams that have been dominant and aren&apos;t projected to face competition: unbeaten in {MIN_GAMES}+ games, winning by {MARGIN}+ a game on
        average, and every opponent they&apos;re scheduled to play is {GAP}+ Power Index points weaker (with none scheduled, no REC team in their grade comes
        within {GAP}). Also noted: strong enough for COMP, and {BLOWOUTS}+ wins by {BLOWOUT}+. A guide only: nothing moves a team.
      </p>
      {programs.map((p) => (
        <div key={p.program} className="space-y-2">
          {programs.length > 1 && <p className="font-semibold">{p.program}</p>}
          {p.teams.length ? (
            <ul className="space-y-2">
              {p.teams.map((t) => (
                <li key={t.id} className="rounded-lg bg-zinc-50 p-2 ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0">
                      <span className="font-semibold">{t.name}</span>
                      <span className="text-xs text-zinc-500">
                        {" "}
                        · {t.group} REC{t.club ? ` · ${t.club}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-zinc-500">
                      {t.wins}–{t.losses} · PI {t.pi} · +{t.margin}
                    </span>
                  </div>
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {t.reasons.map((r, i) => (
                      <li key={i} className="text-zinc-700 dark:text-zinc-200">
                        • {r}
                      </li>
                    ))}
                    {t.notes.map((r, i) => (
                      <li key={`n${i}`} className="text-zinc-500">
                        ◦ {r}
                      </li>
                    ))}
                  </ul>
                  <SupportingInfo t={t} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-zinc-500">No REC teams meet both yet.</p>
          )}
        </div>
      ))}
    </div>
  );
}
