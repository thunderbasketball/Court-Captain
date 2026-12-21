import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { mySeasonRatings } from "@/lib/official-review";
import { seasonStart, toWeekends, weekEnd, weekOf } from "@/lib/official-weeks";
import { myPastOfficiating } from "@/lib/officiating-schedule";
import { TZ, easternDate } from "@/lib/time";
import SubCard from "../SubCard";

const short = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const clock = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const dayShort = (d: Date) => d.toLocaleDateString("en-US", { timeZone: TZ, weekday: "short" });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const two = (n: number) => n.toFixed(2);

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl bg-zinc-50 px-3 py-2 dark:bg-white/5">
      <div className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">{label}</div>
      <div className="text-xl font-bold tabular-nums">{value}</div>
      {note && <div className="text-xs text-zinc-500">{note}</div>}
    </div>
  );
}

// One bar per rating (1 to 5), as wide as its share.
function Spread({ spread }: { spread: number[] }) {
  const most = Math.max(1, ...spread);
  return (
    <div className="space-y-0.5">
      {[5, 4, 3, 2, 1].map((r) => (
        <div key={r} className="flex items-center gap-2 text-xs">
          <span className="w-3 text-right tabular-nums text-zinc-500">{r}</span>
          <div className="h-2.5 flex-1 rounded-full bg-zinc-100 dark:bg-white/10">
            <div
              className={`h-2.5 rounded-full ${r >= 4 ? "bg-emerald-500" : r === 3 ? "bg-amber-400" : "bg-red-500"}`}
              style={{ width: `${(spread[r - 1] / most) * 100}%` }}
            />
          </div>
          <span className="w-5 tabular-nums text-zinc-500">{spread[r - 1]}</span>
        </div>
      ))}
    </div>
  );
}

// 📊 My season (Earl, Dec 21): an official's games this season and how the Head Coaches rated their officiating
// (1–5, lib/official-ratings.ts): Fair Whistle Score (each vote against that coach's own habit) and plain average
// against the League's, the losing bench's average, and both benches; then each weekend (newest first) opens to its
// ratings and the games they worked. Their own only; coaches stay anonymous (no game's own rating is shown).
export default async function MySeasonCard({ user }: { user: SessionUser }) {
  const now = new Date();
  const since = seasonStart(easternDate(now));
  const days = Math.ceil((now.getTime() - new Date(`${since}T00:00:00Z`).getTime()) / 86_400_000) + 1;
  const [games, ratings] = await Promise.all([
    myPastOfficiating({ pool: db, now: () => now }, user.coachId, Math.ceil(days / 7)),
    mySeasonRatings(db, user.coachId, since),
  ]);
  const gameDays = games.map((g) => ({ id: g.id, day: easternDate(g.start) }));
  const weekends = toWeekends(gameDays, ratings?.votes ?? []);
  const line = ratings?.line;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Games" value={String(games.length)} note="this season" />
        <Stat
          label="Fair Whistle"
          value={line ? two(line.fair) : "–"}
          note={ratings ? `League ${two(ratings.league)}${line?.sure === "low" ? " · few ratings yet" : ""}` : "no ratings yet"}
        />
        <Stat label="Average" value={line ? two(line.raw) : "–"} note={line ? `${plural(line.votes, "rating")}` : undefined} />
        <Stat label="Losing bench" value={line?.losers ? two(line.losers.avg) : "–"} note={line?.losers ? plural(line.losers.n, "rating") : undefined} />
      </div>
      {line && (
        <p className="text-xs text-zinc-500">
          Both benches happy (4–5): <b>{line.benches.happy}</b> · Both unhappy (1–2): <b>{line.benches.unhappy}</b> · Split: <b>{line.benches.split}</b> ·
          Mixed: <b>{line.benches.mixed}</b>. Ratings are 1 to 5 from each Head Coach after the game; who rated is never shown. Fair Whistle
          weighs each rating against how that coach usually rates.
        </p>
      )}
      {weekends.length ? (
        <div className="space-y-2">
          {weekends.map((w) => {
            const mine = games.filter((g) => weekOf(easternDate(g.start)) === w.monday);
            return (
              <SubCard
                key={w.monday}
                title={`${short(w.monday)} – ${short(weekEnd(w.monday))}`}
                count={plural(w.games, "game")}
                sub={
                  <span className="text-xs text-zinc-500">
                    {w.avg !== null ? `Average ${two(w.avg)} from ${plural(w.votes, "rating")}` : "Not rated"}
                  </span>
                }
              >
                <div className="space-y-3">
                  {w.votes > 0 ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Spread spread={w.spread} />
                      <ul className="space-y-0.5 text-xs text-zinc-600 dark:text-zinc-300">
                        <li>
                          {plural(w.rated, "game")} rated of {w.games}
                        </li>
                        <li>Both benches happy: {w.bothHappy}</li>
                        <li>Both benches unhappy: {w.bothUnhappy}</li>
                      </ul>
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500">No ratings for this weekend yet.</p>
                  )}
                  {mine.length > 0 && (
                    <ul className="space-y-1.5">
                      {[...mine].reverse().map((g) => (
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
                            {dayShort(g.start)} {clock(g.start)} · {g.place} · Referee {g.position}
                            {g.partner ? ` · with ${g.partner}` : ""}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </SubCard>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-zinc-500">No games worked this season yet.</p>
      )}
    </div>
  );
}
