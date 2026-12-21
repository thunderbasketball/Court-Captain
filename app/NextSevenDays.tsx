import type { ScheduledGame } from "@/lib/scenic-games";
import type { TeamPractice } from "@/lib/practice/schedule";
import type { OwnPractice } from "@/lib/team-practices";
import type { TeamScrimmage } from "@/lib/scrimmages";
import { eventHours, type Rsvp } from "@/lib/event-attendance";
import { easternDate, zonedTime } from "@/lib/time";
import { EventLine } from "./EventAttendance";
import DateBadge from "./DateBadge";
import { scheduleItems } from "./LeagueGames";
import GameShare from "./GameShare";
import { card } from "./ui";

const DAYS = 10; // how far ahead the card looks (was 7)

// The team page's "Next 10 days", just above Staff (Thunder's teams and every organization's): its published games,
// scrimmages, booked practices and own-gym practices from now through the next 10 days, by date and time. The team's staff (and the
// Directors) open each one for attendance; a viewer whose own children are on the team answers ✓ / ✗ for them right on
// the line, until the event starts.
export default function NextSevenDays({
  games,
  practices,
  own,
  scrims = [],
  now,
  team,
  staff,
  mine,
  rsvps,
}: {
  games: ScheduledGame[]; // published only
  practices: TeamPractice[]; // upcoming
  own: OwnPractice[]; // upcoming
  scrims?: TeamScrimmage[]; // upcoming
  now: Date;
  team: { org: string; teamId: string };
  staff: boolean; // takes the team's attendance
  mine: { player: string; firstName: string }[]; // the viewer's own children on the roster
  rsvps: Record<string, Record<string, Rsvp>>; // their answers, by "<kind><id>"
}) {
  const today = easternDate(now);
  const lastDay = easternDate(new Date(now.getTime() + (DAYS - 1) * 86_400_000));
  const until = new Date(now.getTime() + DAYS * 86_400_000);
  // The next game always shows (Earl, Dec 21): none in the 10 days, the next one after them, at the bottom.
  const soon = games.filter((g) => g.date >= today && g.date <= lastDay);
  const later = soon.length
    ? []
    : games
        .filter((g) => g.date > lastDay)
        .sort((a, b) => `${a.date}${a.starts ?? "99:99"}`.localeCompare(`${b.date}${b.starts ?? "99:99"}`))
        .slice(0, 1);
  const items = scheduleItems(
    [...soon, ...later],
    practices.filter((p) => p.startsAt < until),
    own.filter((p) => p.startsAt < until),
    scrims.filter((x) => x.startsAt < until),
    now, // each side's confirm check (green: its coaches confirmed; yellow Thursday, red Friday morning while not)
  );
  const rsvpOpen = (date: string, time: string) => {
    const [y, m, d] = date.split("-").map(Number);
    const timed = time !== "99:99";
    const [hh, mm] = (timed ? time : "00:00").split(":").map(Number);
    return now < eventHours({ start: zonedTime(y, m, d, hh, mm), timed }).rsvpCloses;
  };
  return (
    <section className={`${card} p-4`}>
      <h2 className="mb-1 font-semibold">Next {DAYS} days</h2>
      {items.length > 0 && (staff || mine.length > 0) && (
        <p className="mb-2 text-xs text-zinc-500">
          {mine.length > 0 && `✓ / ✗ whether ${mine.map((p) => p.firstName).join(" and ")} will be there. `}
          {staff && "Tap an event to take attendance."}
        </p>
      )}
      {!items.length ? (
        <p className="text-sm text-zinc-500">No games, scrimmages or practices in the next {DAYS} days.</p>
      ) : (
        <ul className="divide-y divide-zinc-100 rounded-xl bg-zinc-50 px-3 text-sm dark:divide-white/5 dark:bg-white/5">
          {items.map((x) => {
            const key = `${x.event.kind}${x.event.id}`;
            // A game stands out (Earl, Dec 13: Next game folded back in): green, "🏀 Game · In 6 days", and whether its
            // coaches confirmed it.
            const g = x.event.kind === "game" ? games.find((y) => y.id === x.event.id) : undefined;
            const days = g ? Math.round((Date.parse(`${g.date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000) : 0;
            return (
              <EventLine
                key={key}
                game={!!g}
                org={team.org}
                teamId={team.teamId}
                kind={x.event.kind}
                eventId={x.event.id}
                date={<DateBadge date={x.date} past={x.date < today} />}
                dim={x.date < today}
                staff={staff}
                mine={mine.map((p) => ({ ...p, rsvp: rsvps[key]?.[p.player] ?? null }))}
                rsvpOpen={rsvpOpen(x.date, x.time)}
                aside={x.share && x.date >= today && <GameShare id={x.share.id} text={x.share.text} v={x.share.v} />}
              >
                {g && (
                  <span className="mb-0.5 block text-[11px] font-bold tracking-wide text-emerald-700 uppercase dark:text-emerald-300">
                    🏀 Game · {days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`}
                  </span>
                )}
                <span className={g ? "text-base" : ""}>{x.node}</span>
                {g?.seen && !g.result && (
                  <span className="mt-1 block text-xs">
                    <span className={`font-semibold ${g.seen.us ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"}`}>
                      {g.seen.us ? "✓ Your coaches confirmed it" : "Not confirmed yet by your coaches"}
                    </span>
                    {g.opponent !== "TBD" && (
                      <span className="text-zinc-500">
                        {" "}
                        · {g.opponent} {g.seen.them ? "✓ confirmed" : "not yet"}
                      </span>
                    )}
                  </span>
                )}
              </EventLine>
            );
          })}
        </ul>
      )}
    </section>
  );
}
