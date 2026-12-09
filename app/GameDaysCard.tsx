import { db } from "@/lib/db";
import { orgGameDays, type DayGame } from "@/lib/org-game-days";
import { timeLabel } from "@/lib/time";
import SubCard from "./SubCard";
import { rulesPrint, rulesView } from "@/lib/rules-link";
import RulesLinks from "./RulesLinks";
import { genderBg } from "./ui";
import ConfirmCheck from "./ConfirmCheck";
import RefTownButton from "./RefTownButton";
import { confirmedSides } from "@/lib/game-confirm-sides";
import { checkTone } from "@/lib/game-confirm-tone";
import GymNote from "./GymNote";
import Suspensions from "./Suspensions";
import { gameIncidents } from "@/lib/game-incidents";
import { suspensionMap, type GameSuspension } from "@/lib/suspensions";
import { IncidentList } from "./scores/Incidents";
import CorrectScores from "./scores/CorrectScores";
import type { ScoreGame } from "@/lib/scores";
import { easternDate } from "@/lib/time";
import { hostOfficials, money, officialsOn } from "@/lib/official-pay";
import OfficialsDay from "./OfficialsDay";

// Each team's check on a game (green: its coaches confirmed it; yellow Thursday, red Friday morning while not).
type Checks = { seen: Set<string>; now: Date; out: Map<string, GameSuspension[]> }; // out: who's suspended for each game
// Of these games' teams (each side, TBD left out), how many have confirmed: "18 of 26 have confirmed game times".
const confirmedOf = (c: Checks, games: DayGame[]) => {
  const sides = games.flatMap((g) => [g.homeId, g.awayId].flatMap((id) => (id ? [`${g.id}:${id}`] : [])));
  return `${sides.filter((k) => c.seen.has(k)).length} of ${sides.length} have confirmed game times`;
};
const check = (c: Checks, g: DayGame, id: string | null, name: string) =>
  id && <ConfirmCheck tone={checkTone(c.seen.has(`${g.id}:${id}`), g.day, c.now)} team={name} />;

const dayLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

function GameRows({ games, showGym = true, checks }: { games: DayGame[]; showGym?: boolean; checks: Checks }) {
  return (
    <ul className="space-y-1 text-sm">
      {games.map((g) => (
        <li key={g.id} className={`flex gap-3 rounded-lg px-2 py-1.5 ${genderBg(g.gender)}`}>
          <span className="w-16 shrink-0 font-medium tabular-nums">{g.starts ? timeLabel(g.starts) : "TBA"}</span>
          <span className="min-w-0">
            <span className="block">
              <span className="font-medium">{g.away}</span>
              {check(checks, g, g.awayId, g.away)} <span className="text-zinc-500">at</span> <span className="font-medium">{g.home}</span>
              {check(checks, g, g.homeId, g.home)}
            </span>
            <span className="block text-xs text-zinc-500">
              {g.group}
              {showGym && g.gym && ` · ${g.gym}${g.court && g.court !== "Main" ? `, ${g.court}` : ""}`}
            </span>
            {showGym && <GymNote note={g.note} />}
            <Suspensions list={checks.out.get(g.id)} />
          </span>
          {/* The final, away first as the row reads. */}
          {g.score && (
            <span className="ml-auto shrink-0 self-center rounded-md bg-zinc-900 px-1.5 py-0.5 text-xs font-bold text-white tabular-nums dark:bg-white dark:text-zinc-900">
              {g.score}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

// An organization's Game Days card (Home): the Leagues' rules to read and print, then a card per coming Game Day with its
// scoresheets to print (from the Friday before), the schedule at its gyms, and its teams' games by gender and grade.
const printBtn =
  "rounded-full bg-white px-3 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:bg-zinc-900 dark:text-blue-400";

// reftown: the League's Schedulers and Directors of Events get ⬇ RefTown on each Game Day (app/reftown, lib/reftown).
// scores: the games this person may score (lib/scores scoreGames; null: none): a played day gets ✏️ Correct scores on each gym and grade.
export default async function GameDaysCard({
  org,
  now,
  reftown = false,
  scores = null,
  viewOnly = false,
}: {
  org: string;
  now: Date;
  reftown?: boolean;
  scores?: ScoreGame[] | null;
  viewOnly?: boolean;
}) {
  const d = await orgGameDays(db, org, now, true);
  if (!d) return <p className="text-sm text-zinc-500">No League games yet: they show here once your teams are registered or your gyms host games.</p>;
  const ids = d.days.flatMap((x) => [...x.atGyms, ...x.ours].map((g) => g.id));
  const [seen, incidents, out] = await Promise.all([
    confirmedSides(db, ids),
    gameIncidents(
      db,
      d.days.filter((x) => x.played).flatMap((x) => x.ours.map((g) => g.id)),
    ),
    suspensionMap(db, ids),
  ]);
  const checks: Checks = { seen, now, out };
  // Each Game Day's officials at its gyms (the League: every gym), with what each is owed (Earl, Dec 8: past days too).
  const refs = await Promise.all(
    d.days.map((x) =>
      hostOfficials(
        db,
        x.atGyms.map((g) => g.id),
      ).catch(() => []),
    ),
  );
  const firstComing = d.days.find((x) => !x.played);
  const withRules = d.leagues.filter((l) => l.rules || l.url || l.page);
  return (
    <div className="space-y-2">
      <SubCard title="League rules" count={withRules.length ? undefined : "not added yet"}>
        {withRules.length ? (
          <div className="space-y-3">
            {withRules.map((l) => {
              // Its rules page in the app (with a search), when the League has one.
              if (l.page)
                return (
                  <div key={l.id} className="space-y-1.5">
                    <span className="block text-sm font-semibold">{l.name}</span>
                    {/* Opens right here, with its search (app/RulesLinks.tsx). */}
                    <RulesLinks rules={[{ id: l.id, name: l.name, href: `/rules/${l.id}` }]} />
                  </div>
                );
              // The link (a Google Doc shows here and prints as a PDF) when there is one, else the PDF.
              const view = l.url ? rulesView(l.url) : `/program-rules/${l.id}`;
              const print = l.url ? rulesPrint(l.url) : `/program-rules/${l.id}`;
              return (
                <div key={l.id} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{l.name}</span>
                    <span className="flex gap-2">
                      {l.url && (
                        <a
                          href={l.url}
                          target="_blank"
                          rel="noopener"
                          className="rounded-full px-3 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400"
                        >
                          Open
                        </a>
                      )}
                      <a
                        href={print}
                        target="_blank"
                        rel="noopener"
                        className="rounded-full px-3 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400"
                      >
                        🖨 Print
                      </a>
                    </span>
                  </div>
                  {view && (
                    <iframe
                      src={view}
                      title={`${l.name} rules`}
                      loading="lazy"
                      className="h-[70vh] w-full rounded-lg bg-white ring-1 ring-zinc-950/10 dark:ring-white/10"
                    />
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-zinc-500">The League hasn&apos;t added its rules yet.</p>
        )}
      </SubCard>
      {!d.days.length && <p className="text-sm text-zinc-500">No coming Game Days.</p>}
      {d.days.map((day, di) => {
        const officials = refs[di];
        const grades = [...new Set(day.ours.map((g) => `${g.gender} · ${g.grade}`))];
        return (
          <SubCard
            key={day.day}
            title={dayLabel(day.day)}
            count={`${day.played ? "played · " : ""}${d.league ? `${day.ours.length} games` : `${day.ours.length} of our games${day.atGyms.length ? ` · ${day.atGyms.length} at our gyms` : ""}`}`}
            open={day === firstComing}
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {day.leagues.length > 0 && <p className="text-xs text-zinc-500">{day.leagues.join(" · ")}</p>}
                {/* A clean schedule to print (app/print/schedule): by facility (our gyms; the League: every gym) or by division;
                    a played day: ✏️ Correct scores for those who score its games (opens them in place). */}
                {(() => {
                  const buttons = (
                    <>
                      {day.atGyms.length > 0 && (
                        <a
                          href={`/print/schedule?org=${encodeURIComponent(org)}&day=${day.day}&view=facility`}
                          target="_blank"
                          rel="noopener"
                          className={printBtn}
                        >
                          🖨 By facility
                        </a>
                      )}
                      {day.ours.length > 0 && (
                        <a
                          href={`/print/schedule?org=${encodeURIComponent(org)}&day=${day.day}&view=division`}
                          target="_blank"
                          rel="noopener"
                          className={printBtn}
                        >
                          🖨 By division
                        </a>
                      )}
                      {reftown && d.league && <RefTownButton org={org} day={day.day} className={printBtn} />}
                    </>
                  );
                  // ✏️ Correct scores is on each gym and each grade, not here (Earl, Dec 8).
                  return <span className="flex flex-wrap gap-1.5">{buttons}</span>;
                })()}
              </div>
              {day.waiting > 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  {day.waiting} game{day.waiting === 1 ? "" : "s"} not published yet: they show once the League publishes them.
                </p>
              )}
              {d.league ? (
                // The League's own card: every game, by gym (each with its games by time).
                <SubCard title="By gym" count={day.atGyms.length ? `${day.atGyms.length} · ${confirmedOf(checks, day.atGyms)}` : 0}>
                  {day.atGyms.length ? (
                    <div className="space-y-2">
                      {/* A card per gym (its games by time). */}
                      {[...new Set(day.atGyms.map((g) => g.gym ?? "Gym to be set"))].map((k) => {
                        const list = day.atGyms.filter((g) => (g.gym ?? "Gym to be set") === k);
                        const fixHere = day.played ? (scores ?? []).filter((g) => g.day === day.day && (g.gym ?? "Gym to be set") === k) : [];
                        const here = officialsOn(
                          officials,
                          list.map((g) => g.id),
                        );
                        return (
                          <SubCard key={k} title={k} count={`${list.length} · ${confirmedOf(checks, list)}`}>
                            {/* Who officiated (or will) at this gym and what they're paid there, on top (Earl, Dec 8). */}
                            <div className="mb-2">
                              <SubCard
                                title="Officials"
                                count={here.length ? `${here.length} · ${money(here.reduce((n, o) => n + o.owed, 0))} ${day.played ? "paid" : "owed"}` : "none assigned"}
                              >
                                <OfficialsDay officials={here} games={list} />
                              </SubCard>
                            </div>
                            {/* A played day: ✏️ Correct scores for this gym's games (those who score them). */}
                            {fixHere.length > 0 && (
                              <div className="mb-2 flex flex-wrap justify-end gap-2">
                                <CorrectScores games={fixHere} today={easternDate(now)} viewOnly={viewOnly} btnClass={printBtn}>
                                  <></>
                                </CorrectScores>
                              </div>
                            )}
                            {/* The gym's note once, over its games. */}
                            <GymNote note={list[0].note} className="mb-2" />
                            <GameRows games={list} showGym={false} checks={checks} />
                          </SubCard>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-sm text-zinc-500">Not published yet.</p>
                  )}
                </SubCard>
              ) : (
                day.gyms.length > 0 && (
                  <SubCard title="At our gyms" count={day.atGyms.length}>
                    {/* A played day: ✏️ Correct scores for the games at its gyms (those who score them). */}
                    {(() => {
                      const ids = new Set(day.atGyms.map((g) => g.id));
                      const fixGyms = day.played ? (scores ?? []).filter((g) => ids.has(g.id)) : [];
                      return (
                        fixGyms.length > 0 && (
                          <div className="mb-2 flex flex-wrap justify-end gap-2">
                            <CorrectScores games={fixGyms} today={easternDate(now)} viewOnly={viewOnly} btnClass={printBtn}>
                              <></>
                            </CorrectScores>
                          </div>
                        )
                      );
                    })()}
                    {day.atGyms.length ? <GameRows games={day.atGyms} checks={checks} /> : <p className="text-sm text-zinc-500">Not published yet.</p>}
                  </SubCard>
                )
              )}
              <SubCard
                title={d.league ? "By grade" : "Our teams by grade"}
                count={day.ours.length ? `${day.ours.length} · ${confirmedOf(checks, day.ours)}` : 0}
              >
                {day.ours.length ? (
                  <div className="space-y-2">
                    {/* A card per grade (its games by time), each with how many teams have confirmed. */}
                    {grades.map((k) => {
                      const list = day.ours.filter((g) => `${g.gender} · ${g.grade}` === k);
                      // A played day: ✏️ Correct scores for this grade's games (those who score them; Earl, Dec 8).
                      const ids = new Set(list.map((g) => g.id));
                      const fixGrade = day.played ? (scores ?? []).filter((g) => ids.has(g.id)) : [];
                      return (
                        <SubCard key={k} title={list[0].group.replace(/ (REC|COMP)$/, "")} count={`${list.length} · ${confirmedOf(checks, list)}`}>
                          {fixGrade.length > 0 && (
                            <div className="mb-2 flex flex-wrap justify-end gap-2">
                              <CorrectScores games={fixGrade} today={easternDate(now)} viewOnly={viewOnly} btnClass={printBtn}>
                                <></>
                              </CorrectScores>
                            </div>
                          )}
                          <GameRows games={list} checks={checks} />
                        </SubCard>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-zinc-500">No games published for our teams yet.</p>
                )}
              </SubCard>
              {/* 🦓 Officials at its gyms that day: contact, Level, games and pay (the hosting site pays them). */}
              {day.atGyms.length > 0 && (
                <SubCard
                  title="Officials"
                  count={officials.length ? `${officials.length} · ${money(officials.reduce((n, o) => n + o.owed, 0))} ${day.played ? "paid" : "owed"}` : "none assigned"}
                >
                  <OfficialsDay officials={officials} games={day.atGyms} />
                </SubCard>
              )}
              {/* Technicals and ejections noted with our teams' scores (lib/game-incidents): with each ejection's penalty. */}
              {day.played &&
                (() => {
                  const mine = incidents.filter((x) => day.ours.some((g) => g.id === x.matchupId));
                  if (!mine.length) return null;
                  const ej = mine.filter((x) => x.kind === "ejection").length;
                  return (
                    <SubCard
                      title="Technicals & ejections"
                      count={`${mine.length - ej} technical${mine.length - ej === 1 ? "" : "s"} · ${ej} ejection${ej === 1 ? "" : "s"}`}
                      warn
                    >
                      <div className="space-y-2">
                        {day.ours
                          .filter((g) => mine.some((x) => x.matchupId === g.id))
                          .map((g) => (
                            <div key={g.id} className="space-y-1 text-xs">
                              <p className="text-zinc-500">
                                {g.starts ? timeLabel(g.starts) : "Time TBA"} · {g.gym ?? "Gym to be set"} · {g.away} at {g.home}
                              </p>
                              <IncidentList list={mine.filter((x) => x.matchupId === g.id)} />
                            </div>
                          ))}
                      </div>
                    </SubCard>
                  );
                })()}
            </div>
          </SubCard>
        );
      })}
    </div>
  );
}
