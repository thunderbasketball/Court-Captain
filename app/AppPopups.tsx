import { Suspense } from "react";
import { cookies } from "next/headers";
import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { popupAnnouncements, unreadCount } from "@/lib/announcements";
import { TZ } from "@/lib/time";
import { emailImpact } from "@/lib/weekly-emails";
import { assignmentsToAccept } from "@/lib/officiating-schedule";
import { incidentsToAnswer } from "@/lib/game-incidents";
import { gamesToRate } from "@/lib/official-ratings";
import { nameToFinish } from "@/lib/name-needed";
import { rulesToRead } from "@/lib/rules-read";
import { weekToConfirm } from "@/lib/game-confirm";
import { confirmNow } from "@/lib/confirm-clock";
import { waiversDue } from "@/lib/waivers-due";
import { orgInfo } from "@/lib/org-registry";
import WaiversPopup from "./WaiversPopup";
import AnnouncementPopup from "./AnnouncementPopup";
import WeekGamesPopup from "./WeekGamesPopup";
import LiveRefresh from "./LiveRefresh";
import { checkMyWeek } from "./game-confirm-actions";
import RulesReadPopup from "./RulesReadPopup";
import NameNeededPopup from "./NameNeededPopup";
import RateOfficialsPopup from "./RateOfficialsPopup";
import IncidentReviewPopup from "./IncidentReviewPopup";
import AcceptAssignmentsPopup from "./AcceptAssignmentsPopup";
import EmailImpactPopup from "./EmailImpactPopup";
import AssignerDayPopup from "./AssignerDayPopup";
import { assignerNextDays } from "@/lib/assigner-day";
import SchedulerRatingsPopup from "./SchedulerRatingsPopup";
import { schedulerRatings } from "@/lib/scheduler-ratings";
import CoachCheckinSlot from "./checkin/CoachCheckinSlot";

// Everything that pops up for a logged-in person (Earl, Dec 21: the same on the old pages, under AppHeader, and the new
// site, app/league/[org]/preview): a coach's Game Day check-in, then one pop-up at a time. Each loads on its own and never
// holds up the page; none while a Director is viewing as this person.
export default function AppPopups({ user }: { user: SessionUser }) {
  return (
    <>
      {/* A coach's Game Day check-in (on a day they coach). */}
      <Suspense fallback={null}>
        <CoachCheckinSlot user={user} />
      </Suspense>
      {!user.actingBy ? (
        <Suspense fallback={null}>
          <Popups user={user} />
        </Suspense>
      ) : (
        // View as (Earl, Dec 31): the Assigner's Game Day shows too, so you see what they see. Read only.
        <Suspense fallback={null}>
          <AssignerPreview user={user} />
        </Suspense>
      )}
    </>
  );
}

async function Popups({ user }: { user: SessionUser }) {
  const deps = { pool: db, now: () => new Date() };
  const now = new Date();
  const safe = <T,>(what: string, p: Promise<T>, none: T) =>
    p.catch((e) => {
      console.error(`${what} pop-up failed:`, e);
      return none;
    });
  const [popups, week, rules, toRate, toAnswer, toAccept, impact, waivers, assignerDays, ratingWeeks] =
    await Promise.all([
      // Announcements: only read when something is unread.
      safe(
        "Announcements",
        unreadCount(deps, user).then((n) =>
          n ? popupAnnouncements(deps, user) : [],
        ),
        [],
      ),
      // A coach within 96 hours of their next game: this week's games, until they confirm.
      safe("Week's games", weekToConfirm(db, user, confirmNow()), null),
      // Team staff: a League's rules to read once.
      safe("Rules", rulesToRead(db, user, now), null),
      // Head Coaches: rate the officiating of games played.
      safe("Officiating ratings", gamesToRate(db, user, now), null),
      // Scorers and officials: technicals and ejections the other side reported, to confirm or reject.
      safe("Technicals and ejections", incidentsToAnswer(db, user, now), []),
      // Officials: games they were put on and haven't accepted yet.
      safe(
        "Assignments",
        assignmentsToAccept(deps, user).then((list) =>
          list.map((g) => ({
            id: g.id,
            kind: g.league ?? g.kind,
            day: g.start.toLocaleDateString("en-US", {
              timeZone: TZ,
              weekday: "short",
              month: "short",
              day: "numeric",
            }),
            time: g.start.toLocaleTimeString("en-US", {
              timeZone: TZ,
              hour: "numeric",
              minute: "2-digit",
            }),
            place: g.address ? `${g.place} · ${g.address}` : g.place,
            home: g.home,
            away: g.away,
            position: g.position,
            partner: g.partner,
            group: g.group,
          })),
        ),
        [],
      ),
      // Directors of Events: the weekly emails' impact; once per visit (a 6-hour cookie).
      (await cookies()).has("email_impact_seen")
        ? []
        : safe("Email impact", emailImpact(deps, user), []),
      // Parents: waivers still to sign for their players' tryout sign-ups (a 2nd parent, or new words).
      safe(
        "Waivers",
        waiversDue(db, user.coachId).then(async (d) => (d ? { due: d, org: (await orgInfo(db, d.players[0].org))?.name ?? "" } : null)),
        null,
      ),
      // 🦓 An officials group's Assigner: their next Game Day at each login, then every 3 hours (a cookie; Earl, Dec 31).
      (await cookies()).has("assigner_day_seen") ? [] : safe("Assigner's day", assignerNextDays(deps, user), []),
      // 🦓 The Scheduler's ratings of the last Game Day, Saturday to Tuesday, once a day (Earl, Jan 1).
      (await cookies()).has("scheduler_ratings_seen") ? [] : safe("Scheduler's ratings", schedulerRatings(deps, user), []),
    ]);
  const needName = nameToFinish(user);
  // One at a time. The week's games come first (Earl, Dec 5): a coach within 96 hours of a game sees nothing else until
  // they confirm. Then technicals, games to accept, rating the officiating, their name when it's TBD, announcements,
  // the League's rules, and the weekly emails' impact.
  const pick = week ? (
    <WeekGamesPopup games={week.games} change={week.change} />
  ) : waivers ? (
    <WaiversPopup due={waivers.due} orgName={waivers.org} />
  ) : toAnswer.length > 0 ? (
    <IncidentReviewPopup items={toAnswer} />
  ) : toAccept.length > 0 ? (
    <AcceptAssignmentsPopup items={toAccept} />
  ) : toRate ? (
    <RateOfficialsPopup games={toRate} />
  ) : assignerDays.length > 0 ? (
    <AssignerDayPopup days={assignerDays} />
  ) : ratingWeeks.length > 0 ? (
    <SchedulerRatingsPopup weeks={ratingWeeks} />
  ) : needName ? (
    <NameNeededPopup
      first={user.firstName}
      last={user.lastName}
      need={needName}
    />
  ) : popups.length > 0 ? (
    <AnnouncementPopup items={popups} />
  ) : rules ? (
    <RulesReadPopup {...rules} />
  ) : impact.length > 0 ? (
    <EmailImpactPopup items={impact} />
  ) : null;
  return (
    <>
      {/* A page left open on a phone: when the coach comes back to it (and every 5 minutes), a quick check whether their
          week's games (or games to rate) should pop up; if that changed, the page refreshes in place (Earl, Dec 11). */}
      <LiveRefresh
        stamp={`${week ? "confirm" : "none"}|${toRate ? toRate.map((g) => g.id).join(",") : "none"}`}
        check={checkMyWeek}
        seconds={300}
      />
      {pick}
    </>
  );
}

async function AssignerPreview({ user }: { user: SessionUser }) {
  const days = await assignerNextDays({ pool: db, now: () => new Date() }, user).catch((e) => {
    console.error("Assigner's day pop-up failed:", e);
    return [];
  });
  if (days.length > 0) return <AssignerDayPopup days={days} preview />;
  const weeks = await schedulerRatings({ pool: db, now: () => new Date() }, user).catch((e) => {
    console.error("Scheduler's ratings pop-up failed:", e);
    return [];
  });
  return weeks.length > 0 ? <SchedulerRatingsPopup weeks={weeks} preview /> : null;
}
