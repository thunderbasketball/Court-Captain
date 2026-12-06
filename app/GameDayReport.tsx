import type { GameDayReport as Report, ReportGame, ReportGym } from "@/lib/gameday-report";
import { gymFlags, gymIndicators, type Grade } from "@/lib/gameday-report";
import { timeLabel } from "@/lib/time";
import SubCard from "./SubCard";
import GymNote from "./GymNote";
import GameDayShare from "./GameDayShare";
import { IncidentList } from "./scores/Incidents";
import OfficialNotes from "./scores/OfficialNotes";

// 📋 Game Day Report (lib/gameday-report.ts): after a Game Day, did everything get taken care of? A few numbers on top,
// then each gym as a card that opens in place (amber while something needs a look), then the forfeits and the games
// that need a look across every gym. Ratings by gym and game only: coaches are never named.
const weekday = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const mins = (m: number | null) => (m === null ? "–" : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);
const of = (a: number, b: number) => `${a} of ${b}`;

function Tile({ label, value, note, bad }: { label: string; value: string; note?: string; bad?: boolean }) {
  return (
    <div className={`rounded-lg px-3 py-2 ring-1 ${bad ? "bg-amber-50 ring-amber-300 dark:bg-amber-500/10 dark:ring-amber-500/40" : "bg-zinc-50 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10"}`}>
      <p className="text-[11px] font-medium tracking-wide text-zinc-500 uppercase">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      {note && <p className="text-[11px] text-zinc-500">{note}</p>}
    </div>
  );
}

function Tiles({ t }: { t: ReportGym }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Tile label="Scores in" value={of(t.scored, t.games)} note={`avg ${mins(t.avgLag)} after tip-off`} bad={t.scored < t.games || t.lateScores > 0} />
      <Tile label="Teams checked in" value={of(t.teamsIn, t.teams)} note={t.lateIn ? `${t.lateIn} after tip-off` : "at the gate"} bad={t.teamsIn < t.teams} />
      <Tile label="Forfeits" value={String(t.forfeits)} />
      <Tile label="Short of officials" value={String(t.short)} note={t.saidNo ? `${t.saidNo} said they can't make it` : "1 for K–1st, else 2"} bad={t.short > 0} />
      <Tile label="Week confirmed" value={of(t.confirmed, t.teams)} note="teams whose coaches confirmed" />
      <Tile label="Officiating" value={t.average === null ? "–" : t.average.toFixed(2)} note={`${of(t.rated, t.games)} games rated`} />
      <Tile label="Late scores" value={String(t.lateScores)} note="entered 3+ hours after tip-off" bad={t.lateScores > 0} />
    </div>
  );
}

// A team's name with ✓ (a coach checked in at the gate) or ✗.
function Team({ name, inn }: { name: string; inn: boolean }) {
  return (
    <span className={inn ? "" : "text-amber-700 dark:text-amber-400"}>
      <span aria-label={inn ? "checked in" : "not checked in"}>{inn ? "✓" : "✗"}</span> {name}
    </span>
  );
}

function GameRow({ g }: { g: ReportGame }) {
  const score = g.forfeit ? `${g.forfeit === "home" ? g.home : g.away} forfeited` : g.homeScore === null ? "No score" : `${g.homeScore}–${g.awayScore}`;
  return (
    <li className="py-1.5 text-xs">
      <p className="flex justify-between gap-2 text-zinc-500">
        <span>
          {timeLabel(g.starts)} · {g.court}
        </span>
        <span className={g.forfeit || g.homeScore !== null ? "" : "font-semibold text-red-700 dark:text-red-400"}>
          {score}
          {g.lag !== null && ` · in ${mins(g.lag)}`}
        </span>
      </p>
      <p className="flex flex-wrap gap-x-3">
        <Team name={g.home} inn={g.checkedIn.home} />
        <span className="text-zinc-400">vs</span>
        <Team name={g.away} inn={g.checkedIn.away} />
      </p>
      <p className="text-zinc-500">
        <span className={!g.forfeit && g.officials < g.needed ? "font-semibold text-amber-700 dark:text-amber-400" : ""}>🦓 {g.officials} of {g.needed}</span>
        {g.saidNo > 0 && ` (${g.saidNo} can't make it)`}
        {g.scoredBy && ` · entered by ${g.scoredBy}`}
      </p>
    </li>
  );
}

// A gym's key indicators, under its name (open or closed): green on target, amber close, red needs work.
const CHIP: Record<Grade, string> = {
  good: "bg-emerald-50 text-emerald-800 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  fair: "bg-amber-50 text-amber-800 ring-amber-600/25 dark:bg-amber-500/10 dark:text-amber-300",
  poor: "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-300",
};
function Indicators({ g }: { g: ReportGym }) {
  return (
    <span className="flex flex-wrap gap-1">
      {gymIndicators(g).map((x) => (
        <span key={x.label} className={`rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ring-1 ${CHIP[x.grade]}`}>
          {x.label} <span className="font-bold">{x.value}</span>
        </span>
      ))}
    </span>
  );
}

function GymCard({ g, games }: { g: ReportGym; games: ReportGame[] }) {
  const flags = gymFlags(g);
  return (
    <SubCard title={g.name} count={flags.length ? `${flags.length} to look at` : "✓ all set"} warn={flags.length > 0} sub={<Indicators g={g} />}>
      {flags.length > 0 && (
        <ul className="mb-2 list-disc pl-5 text-sm text-amber-800 dark:text-amber-300">
          {flags.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
      <GymNote note={g.note} className="mb-2" />
      <p className="text-xs text-zinc-500">
        Scores: {of(g.scored, g.games)}, avg {mins(g.avgLag)} after tip-off (latest {mins(g.maxLag)}) · Checked in: {of(g.teamsIn, g.teams)} teams
        {g.average !== null && ` · Officiating ${g.average.toFixed(2)} (${g.rated} rated)`}
      </p>
      {g.scorers.length > 0 && <p className="text-xs text-zinc-500">Entered by: {g.scorers.map((s) => `${s.name} (${s.games})`).join(", ")}</p>}
      <ul className="mt-1 divide-y divide-zinc-100 dark:divide-white/5">
        {games.map((x) => (
          <GameRow key={x.id} g={x} />
        ))}
      </ul>
    </SubCard>
  );
}

function List({ title, games, empty }: { title: string; games: ReportGame[]; empty: string }) {
  return (
    <SubCard title={title} count={games.length} warn={games.length > 0}>
      {games.length ? (
        <ul className="divide-y divide-zinc-100 dark:divide-white/5">
          {games.map((g) => (
            <li key={g.id} className="py-1.5 text-xs">
              <p className="text-zinc-500">
                {g.gym} · {timeLabel(g.starts)} · {g.court}
              </p>
              <p>
                {g.home} vs {g.away}
                {g.forfeit && <span className="font-semibold"> · {g.forfeit === "home" ? g.home : g.away} forfeited</span>}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-500">{empty}</p>
      )}
    </SubCard>
  );
}

export default function GameDayReport({ r, org }: { r: Report; org: string }) {
  const league = r.scope === "league";
  const byTime = (a: ReportGame, b: ReportGame) => a.starts.localeCompare(b.starts) || a.gym.localeCompare(b.gym) || a.court.localeCompare(b.court);
  const forfeits = r.games.filter((g) => g.forfeit).sort(byTime);
  const missing = r.games.filter((g) => !g.forfeit && g.homeScore === null).sort(byTime);
  const nobody = r.games.filter((g) => !g.forfeit && !g.checkedIn.home && !g.checkedIn.away).sort(byTime);
  const short = r.games.filter((g) => !g.forfeit && g.officials < g.needed).sort(byTime);
  const low = league ? r.games.filter((g) => g.ratings.length && g.ratings.reduce((a, b) => a + b, 0) / g.ratings.length <= 2).sort(byTime) : [];
  return (
    <div className="space-y-3">
      <GameDayShare org={org} day={r.day} />
      <p className="text-sm text-zinc-500">
        {weekday(r.day)} · {league ? "every gym in the League" : "our gyms"}. Amber: something to look at.
      </p>
      <Tiles t={r.total} />
      <div className="space-y-2">
        {r.gyms.map((g) => (
          <GymCard key={g.key} g={g} games={r.games.filter((x) => x.gymKey === g.key)} />
        ))}
      </div>
      <div className="space-y-2">
        <List title="Missing scores" games={missing} empty="Every game has a score or a forfeit." />
        <List title="Forfeits" games={forfeits} empty="No forfeits." />
        <List title="No coach checked in" games={nobody} empty="Every game had a coach checked in." />
        <List title="Short of officials" games={short} empty="Every game had its officials (1 for K and 1st, else 2)." />
        {league && <List title="Officiating rated 2 or lower" games={low} empty="No game rated that low." />}
        <Incidents r={r} />
        <Notes r={r} />
      </div>
    </div>
  );
}

// The officials' notes on the day's games (lib/official-notes), by game. Amber while there are any.
function Notes({ r }: { r: Report }) {
  const games = r.games.filter((g) => r.officialNotes.some((x) => x.matchupId === g.id));
  return (
    <SubCard title="📝 Officials' notes" count={r.officialNotes.length} warn={r.officialNotes.length > 0}>
      {games.length ? (
        <ul className="space-y-2">
          {games.map((g) => (
            <li key={g.id} className="space-y-1 text-xs">
              <p className="text-zinc-500">
                {g.gym} · {timeLabel(g.starts)} · {g.court} · {g.away} at {g.home}
              </p>
              <OfficialNotes gameId={g.id} list={r.officialNotes.filter((x) => x.matchupId === g.id)} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-500">No notes from the officials.</p>
      )}
    </SubCard>
  );
}

// Technicals and ejections noted with the scores (lib/game-incidents), by game: each with who it was on, and for an
// ejection which of theirs it is in the League and the rule's penalty. Red while any ejection, amber for technicals.
function Incidents({ r }: { r: Report }) {
  const games = r.games.filter((g) => g.technicals || g.ejections);
  const ej = r.total.ejections;
  const count = r.total.technicals + ej ? `${r.total.technicals} technical${r.total.technicals === 1 ? "" : "s"} · ${ej} ejection${ej === 1 ? "" : "s"}` : 0;
  return (
    <SubCard title="Technicals & ejections" count={count} warn={!!count}>
      {games.length ? (
        <ul className="space-y-2">
          {games.map((g) => (
            <li key={g.id} className="space-y-1 text-xs">
              <p className="text-zinc-500">
                {g.gym} · {timeLabel(g.starts)} · {g.court} · {g.away} at {g.home}
              </p>
              <IncidentList list={r.incidents.filter((x) => x.matchupId === g.id)} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-500">None noted with the scores.</p>
      )}
    </SubCard>
  );
}
