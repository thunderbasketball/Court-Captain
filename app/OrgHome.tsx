import GameDaysCard from "./GameDaysCard";
import TournamentsCard, { TOURNAMENT_ADD } from "./tournaments/TournamentsCard";
import DiscountsCard from "./discounts/DiscountsCard";
import { pendingTournaments, tournamentRole } from "@/lib/tournaments";
import TeamSeasons from "./org/thunder/teams/TeamSeasons";
import { confirmNow } from "@/lib/confirm-clock";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { currentUser, devBypass } from "@/lib/auth/server";
import type { SessionUser } from "@/lib/auth/service";
import { currentContexts, currentScenic } from "@/lib/contexts-server";
import { db } from "@/lib/db";
import { orgFeatures } from "@/lib/features";
import { innerParams } from "@/lib/home-card-href";
import { seesHostDocuments } from "@/lib/host-documents";
import { assignerCount, hasArea, isOrgAdmin, isOrgOwner, isOrgStaff, orgHasArea, type Area } from "@/lib/org-admin";
import { orgMetrics, practiceMetrics, teamsMissing } from "@/lib/org-metrics";
import { orgInfo } from "@/lib/org-registry";
import { followRename } from "@/lib/org-rename";
import { isOrgSlug, type OrgSlug } from "@/lib/orgs";
import { gamesAsks, gymsWithoutOfficials, officiatesGames, officiatingRequests, schedulesGames } from "@/lib/officiating";
import { officiatingSummary } from "@/lib/officiating-schedule";
import { managesOfficials } from "@/lib/officials";
import { directorAlerts } from "@/lib/director-alerts";
import { gamesToCorrect } from "@/lib/schedule-corrections";
import { openCount, orgConflicts } from "@/lib/roster-conflicts";
import { scheduleAnalysis } from "@/lib/scenic-analysis";
import { uniformRequests } from "@/lib/uniforms";
import AppHeader from "./AppHeader";
import { AddIcon, CardPanel } from "./CardIcons";
import CentersCard, { AddCenterPanel, CENTER_ADD } from "./CentersCard";
import PageMenus from "./PageMenus";
import { RecentImports, teamMenus, type TeamAddTools } from "./TeamsList";
import { centerAddTeam } from "@/lib/center-names";
import { WarningsView } from "./warnings/TeamWarningsCard";
import { orgTeamWarnings, warningsFor } from "@/lib/team-warnings";
import { AddTeamPanel } from "./AddTeam";
import { addTeamInSeason, addTeamToCenter } from "./org/[slug]/teams/actions";
import CreateSeasonTeams from "./CreateSeasonTeams";
import { listOrgCoaches, teamScope } from "@/lib/org-teams";
import { recAllowed } from "@/lib/rec-orgs";
import { centersDirectedBy, centersView } from "@/lib/centers";
import CourtSyncCard, { anyCourtSync, courtSyncAlert, type CourtSyncParts } from "./hosting/CourtSyncCard";
import { GymToolIcons, GymToolPanels } from "./GymTools";
import MembersCards, { type MemberCard } from "./MembersCards";
import { OrgMetricsWithVisits, todoCounts } from "./OrgMetrics";
import RegistrationsCard from "./RegistrationsCard";
import FeePaymentsCard from "./FeePaymentsCard";
import { feeCounts } from "@/lib/fee-charges";
import FinancialsCard from "./FinancialsCard";
import ProgramsCard, { programCount } from "./ProgramsCard";
import SubCard from "./SubCard";
import { RosterDiffList } from "./RosterDiffs";
import WeekConfirmations, { WeekConfirmationsBody, confirmCount } from "./WeekConfirmations";
import { weekTeams } from "@/lib/game-confirm";
import { orgRosterDiffs } from "@/lib/roster-variance";
import { CardsOutline, HeaderOutline } from "./PageOutline";
import SupportCard from "./SupportCard";
import WhatsNew from "./support/WhatsNew";
import { supportFor } from "@/lib/support-audience";
import { newsFor } from "@/lib/whats-new-seen";
import OwnerRemovalCard from "./OwnerRemovalCard";
import { myOwnerRemovals } from "@/lib/owner-removal";
import ScoresList from "./scores/ScoresList";
import OfficialReview, { HostOfficialReview } from "./OfficialReview";
import GameDayReport from "./GameDayReport";
import PublishedReport from "./PublishedReport";
import HomeScreenReport from "./HomeScreenReport";
import { homeScreenReport } from "@/lib/home-screen";
import { isPlatformAdmin } from "@/lib/platform";
import { publishedDays } from "@/lib/published-report";
import OfficialPayReport, { latestPay, payDate } from "./OfficialPayReport";
import GymNotesCard from "./GymNotesCard";
import OutsideGamesCard from "./games/OutsideGamesCard";
import { gymNotes } from "@/lib/gym-notes";
import { groupReview, hostFacilityReview, officialReview, unratedTeams } from "@/lib/official-review";
import { recToCompReport } from "@/lib/rec-to-comp";
import { gameQualityReport } from "@/lib/game-quality";
import GameQualityReport from "./GameQualityReport";
import RecToCompReport from "./RecToCompReport";
import { officialPayReport } from "@/lib/official-pay-report";
import { gameDayReport, gymFlags } from "@/lib/gameday-report";
import OfficialsDay from "./OfficialsDay";
import { scoresheetDay, type SheetGym } from "@/lib/scoresheet-days";
import { scoreOpensAt, SCORE_AFTER_MIN } from "@/lib/scores";
import { hostOfficials, money } from "@/lib/official-pay";
import { easternDate } from "@/lib/time";
import { scoreGames } from "@/lib/scores";
import { leagueDuplicates, orgDuplicates } from "@/lib/duplicate-numbers";
import OfficialsCard from "./officials/OfficialsCard";
import GamesToOfficiateCard from "./officiating/GamesToOfficiateCard";
import MyOfficiatingCard from "./officiating/MyOfficiatingCard";
import MyAvailabilityCard from "./officiating/MyAvailabilityCard";
// Each part's contents (several still read the data where that organization keeps it today: Thunder's own teams,
// practices and uniforms tables, Scenic City's League tables, and every other organization's).
import { OrgTeamsContent, loadOrgTeams } from "./org/[slug]/teams/content";
import { TeamsByLevel, teamMix } from "./TeamRow";
import { PageTitle } from "./ui";
import { OrgFacilitiesContent } from "./org/[slug]/facilities/content";
import { OrgMembersContent } from "./org/[slug]/members/content";
import { PracticeContent } from "./org/thunder/practice/content";
import HowPracticesWork from "./HowPracticesWork";
import { SeasonContent } from "./org/thunder/practice/season/content";
import { UniformsContent } from "./org/thunder/uniforms/content";
import { VendorGear } from "./org/thunder/uniforms/VendorPanel";
import { UniformSearchIcon } from "./org/thunder/uniforms/UniformSearch";
import UniformRequests from "./org/thunder/UniformRequests";
import { FacilitiesContent } from "./org/thunder/facilities/content";
import { GymsContent } from "./org/thunder/facilities/gyms/content";
import { BLACKOUT_ADD, BlackoutsContent } from "./org/thunder/facilities/blackouts/content";
import { TeamGymsContent } from "./org/thunder/facilities/team-gyms-content";
import { MembersContent } from "./org/thunder/members/content";
import { ScenicTeamsContent } from "./org/scenic-city/teams/content";
import { resetIds } from "@/lib/login-reset";
import { ScenicUsersContent } from "./org/scenic-city/users/content";
import { ScenicCoachesContent } from "./org/scenic-city/members/coaches/content";
import { ScheduleAnalysis } from "./org/scenic-city/ScheduleAnalysis";
import OrgPlaybookCard from "./OrgPlaybookCard";
import RegisterPrograms from "./RegisterPrograms";
import OpenInvoicesCard from "./OpenInvoicesCard";
import { openInvoices, pastDueInvoices } from "@/lib/invoices";
import PastDueNotice from "./PastDueNotice";
import { getCart } from "@/lib/cart";
import { pendingInvoices } from "@/lib/cart-invoices";
import PendingInvoices from "./cart/PendingInvoices";
import CartList from "./cart/CartList";
import { stripeApi } from "@/lib/stripe/client";
import { payee } from "@/lib/stripe/registration";
import PaidNotice from "./PaidNotice";
import { Suspense } from "react";
import { eventTeamsCount, myLeagueTeamsCount, unregisteredTeams } from "@/lib/current-registrations";
import { myLeagueTeams } from "@/lib/scenic-team-page";

// The Teams card's count: "5", or "5 · 1 not registered" while some aren't in any current event.
async function teamsCount(org: string, now: Date) {
  const t = await unregisteredTeams(db, org, now);
  return t.unregistered ? `${t.total} · ${t.unregistered} not registered` : t.total;
}
import { orgPrograms } from "@/lib/org-leagues";
import { thunderPrograms } from "@/lib/thunder-leagues";
import { gamesAtGymsToday, gateGyms, gateList } from "@/lib/coach-checkin";
import GateCheckin from "./checkin/GateCheckin";

// Every organization's Home (SPEC.md section 14), one page for all: a stack of cards in one order, each shown only when
// the organization has that feature and the person has the role for it, never because of which organization it is:
// Home · Teams · Programs · Scheduler · Practice · Uniforms · Facilities (with CourtSync) · Members · Games to officiate ·
// Support. Only open cards are built (`?open=teams,members`); a card's title, count and red alert always show.
export default async function OrgHome({ org: asked, searchParams }: { org: string; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect(devBypass ? "/dev-login" : "/login");
  await followRename(asked, (s) => `/org/${s}`);
  const org: OrgSlug = asked;
  const o = isOrgSlug(org) ? await orgInfo(db, org) : null;
  if (!o) notFound();
  // Anyone with a role there (CourtCaptain staff too, in the background) or on one of its teams' staff (a Team Manager or
  // Team Parent sees their team); everyone else goes to their own start page.
  const roles = await homeRoles(user.coachId, org);
  if (!roles.length) redirect("/");
  // Someone here only through a team's staff (no Owner, Admin or Director chip): their Home is their team's page, like a
  // Thunder coach's team chip (the one they used last, else their first team).
  {
    const { contexts, active } = await currentContexts(user);
    const mine = contexts.filter((c) => c.org === org);
    if (mine.length && mine.every((c) => c.key.startsWith("team:") || c.key.startsWith("orgteam:")))
      redirect((mine.find((c) => c.key === active?.key) ?? mine[0]).href);
  }
  // A League coach in Scenic City (Coach or Solo only: no Owner, Admin, Director or club contact role): their Home is
  // their League team's page, like an organization coach's (the League's program details stay for its directors).
  if (org === "scenic-city" && roles.every((r) => r === "Coach" || r === "Solo" || r === "Request")) {
    const [first] = await myLeagueTeams(db, user.coachId);
    if (first) redirect(`/org/scenic-city/teams/${first.id}`);
  }
  // The header's chips: the role this Home is shown as.
  const scenic = org === "scenic-city" ? await currentScenic(user) : null;
  const context = org === "thunder" ? "director" : scenic ? scenic.key : `org:${org}`;
  // Who may be here is settled above; the header and the cards then each show as soon as they're ready.
  return (
    <>
      <Suspense fallback={<HeaderOutline />}>
        <AppHeader user={user} context={context} tab={org === "thunder" ? "thunder-home" : org === "scenic-city" ? "scenic-home" : "org-home"} />
      </Suspense>
      <Suspense fallback={null}>
        <PaidNotice />
      </Suspense>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 lg:max-w-6xl">
        <Suspense fallback={<CardsOutline n={7} />}>
          <HomeCards user={user} org={org} roles={roles} searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

// The roles that bring someone to an organization's Home (also the League page preview's, for the organization picked).
export async function homeRoles(coachId: string, org: string): Promise<string[]> {
  return (
    await db.query<{ role: string }>(
      `select role from org_roles where coach_id = $1 and org = $2 and role <> 'Request'
       union select 'Director' where acts_as($1, $2, 'Director')
       union select 'Staff' where exists (select 1 from org_team_coaches c join org_teams t on t.id = c.team_id
                                           where c.coach_id = $1 and t.org = $2 and t.archived_at is null)
       union select 'Staff' where $2 = 'scenic-city' and exists (select 1 from scenic_team_staff s where s.coach_id = $1)
       union select 'Center Director' where exists (select 1 from org_center_directors d join org_centers c on c.id = d.center_id
                                                     where d.coach_id = $1 and c.org = $2)
       union select 'Center Staff' where exists (select 1 from org_center_staff s join org_centers c on c.id = s.center_id
                                                  where s.coach_id = $1 and c.org = $2)
       union select 'Official:' || level from org_officials where coach_id = $1 and org = $2 and level is not null`,
      [coachId, org],
    )
  ).rows.map((r) => r.role);
}

// Home's cards: their counts and alerts, and what's in the open ones.
async function HomeCards({
  user,
  org,
  roles,
  searchParams,
}: {
  user: SessionUser;
  org: OrgSlug;
  roles: string[];
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { cards, open } = await homeCardList(user, org, roles, await searchParams);
  return <MembersCards cards={cards} open={open} heading={null} />;
}

// Home's cards in order (each for who may see it), and which are open: shared with the League page preview, which shows
// the organization picked as its menu's cards (Earl, Dec 9: one view for every organization). A card's body is built
// only where it's shown.
export async function homeCardList(
  user: SessionUser,
  org: OrgSlug,
  roles: string[],
  sp: Record<string, string | string[] | undefined>,
  // lite (the new site preview's League cards; Earl, Dec 21: it took ~10 s): skip what only Home's Metrics, Teams,
  // Programs and Reports need (the preview has its own), so their counts and red alerts aren't worked out.
  lite = false,
  // preview (the new site preview; Earl, Dec 21): roster changes to approve get their own card (Home has them in At a Glance).
  preview = false,
  // glance (the preview with no card open: its At a Glance is on screen, Earl, Dec 21): its numbers are needed then.
  glance = false,
): Promise<{ cards: MemberCard[]; open: string | null }> {
  // An old link to Register ALL (?open=register) opens 📝 Register Teams (its own card since Dec 31).
  const asked = typeof sp.open === "string" ? sp.open.split(",") : null;
  // Nothing asked for: a referee's own games are open (the first thing they come for).
  const openCard = asked?.map((k) => (k === "register" ? "register-teams" : k)).join(",") ?? (roles.some((r) => r.startsWith("Official:")) ? "my-officiating" : null);
  const inner = Promise.resolve(innerParams(sp));
  const here = Promise.resolve({ slug: org });
  const now = new Date();

  const area = (...a: Area[]) => orgHasArea(db, user.coachId, org, ...a);
  const [
    features,
    admin,
    teamsArea,
    playersArea,
    eventsArea,
    programsArea,
    practicesArea,
    uniformsArea,
    facilitiesArea,
    schedulingArea,
    officials,
    clubCoach,
    centersArea,
    myCenters,
  ] = await Promise.all([
    orgFeatures(db, org),
    isOrgAdmin(db, user.coachId, org),
    area("teams"),
    area("players"),
    area("practices"), // Development: open gyms, tryouts & trainings too
    area("programs"),
    area("practices"),
    area("uniforms"),
    area("facilities"),
    area("scheduling"),
    managesOfficials(db, user, org),
    // Coaches a team of its own (they see their teams on Home).
    db.query("select 1 from org_team_coaches c join org_teams t on t.id = c.team_id where t.org = $1 and c.coach_id = $2 limit 1", [org, user.coachId]),
    area("centers"),
    centersDirectedBy(db, user.coachId, org), // a Center Director: their Centers' teams
  ]);
  const has = (f: Parameters<typeof features.has>[0]) => features.has(f);
  const owner = await isOrgOwner(db, user.coachId, org); // Registrations (Owners only, for now)
  // A League's own coaches and solo teams (they register teams in its programs).
  const leagueMember = has("team-registration") && (roles.includes("Solo") || roles.includes("Coach"));

  // What the card titles need (counts and red alerts); the cards' contents are built only when opened.
  // In the new site preview only while its At a Glance is on screen (Earl, Dec 21: slow with a card open; At a Glance
  // empty without them); the red alerts below work them out on their own when there are none.
  const metrics = admin && !lite && (!preview || glance) ? await orgMetrics({ pool: db, now: () => now }, user, org) : null;
  const todo = metrics ? todoCounts(metrics) : null;
  // Roster differences (Earl, Dec 10): League rosters against current team rosters, for its Owners, Admins and Directors of Teams.
  const rosterDiffs = (admin || teamsArea) && (!lite || preview) ? await orgRosterDiffs(db, user, org, now) : [];
  // This week's game confirmations by team (Earl, Dec 10), for all its staff (Owners, Admins and Directors): Home's top card
  // until every one of its teams has confirmed, then inside At a Glance.
  // The test clock (lib/confirm-clock.ts; the Mac only) moves this card with the pop-up.
  const weekList = (await isOrgStaff(db, user.coachId, org)) ? await weekTeams(db, org, confirmNow()) : [];
  const notConfirmed = weekList.some((t) => !t.confirmed);
  const clubTeams = has("team-building") && (teamsArea || !!clubCoach.rowCount || myCenters.length > 0);
  const leagueTeams = has("team-registration") && (teamsArea || leagueMember);
  // CourtCenters with every team in a Center: the teams live under each Center, so the Centers card stands in for the
  // Teams card (its city-wide tools at its top) for everyone who sees it; Directors of Programs see it too.
  const centersOwn =
    has("centers") &&
    !!(
      await db.query<{ ok: boolean }>(
        `select exists (select 1 from org_centers where org = $1)
            and not exists (select 1 from org_teams where org = $1 and archived_at is null and center_id is null) as ok`,
        [org],
      )
    ).rows[0]?.ok;
  // A Center Director (no city-wide role): each Center they direct is its own Home card, named for it.
  const ownCenters =
    has("centers") && !centersArea && !teamsArea && myCenters.length > 0
      ? (await db.query<{ id: string; name: string }>("select id::text, name from org_centers where id = any($1::bigint[]) order by lower(name)", [myCenters]))
          .rows
      : [];
  const centersShown = has("centers") && (centersArea || myCenters.length > 0 || (centersOwn && teamsArea));
  // A Center with no Center Director is a warning: the Centers card flashes red.
  const centerNoDirector =
    centersShown &&
    !!(
      await db.query("select 1 from org_centers c where c.org = $1 and not exists (select 1 from org_center_directors d where d.center_id = c.id) limit 1", [
        org,
      ])
    ).rowCount;
  const teamsInCenters = centersOwn && centersShown && clubTeams && org !== "thunder";
  // 💳 Fee payments: Directors of Programs (payments due) and Owners (refunds, Earl Dec 24).
  const fees = org === "thunder" && (teamsArea || owner) && has("player-registration") ? await feeCounts(db, now) : null;
  const practiceOn = has("practice") && practicesArea;
  const uniformsOn = has("uniforms") && uniformsArea;
  // CourtCredit (Dec 25): the Tournaments card, for the organization's staff (and waiting suggestions to approve) and its coaches.
  const tournamentsAs = has("credits") ? await tournamentRole(db, user, org) : null;
  const tournamentsWaiting = tournamentsAs === "manage" ? await pendingTournaments(db, org) : 0;
  const hostsGames = has("hosting-available") && facilitiesArea; // its own gyms host other organizations' games
  const leagueFacilities = has("hosting-partners") && facilitiesArea; // a League: game days, courts and hosting organizations
  const ownGyms = has("practice") ? facilitiesArea || practicesArea : hostsGames;
  const scheduler = has("programs") && schedulingArea;
  const scenicTeamRegs = org === "scenic-city" && has("team-registration");
  const [alerts, requests, practice, documents, noOfficials, officiating, toOfficiate, assigners, asking] = await Promise.all([
    // Teams and Uniforms flash while a team or a uniform is missing something (teams kept in Thunder's tables).
    (clubTeams && org === "thunder") || uniformsOn ? directorAlerts(db, now) : null,
    uniformsOn ? uniformRequests({ pool: db, now: () => now }, user) : null,
    practiceOn ? practiceMetrics(db, now) : null,
    seesHostDocuments(db, user, org),
    leagueFacilities ? gymsWithoutOfficials(db, org) : 0,
    // Officials groups asking to officiate its games (a League's Admins and Schedulers or Programs).
    has("hosting-partners") ? officiatingRequests({ pool: db }, user, org) : null,
    // Games to officiate: an Officials Group, or an organization a League picked to officiate one of its gyms.
    (await schedulesGames(db, org)) ? officiatingSummary({ pool: db, now: () => now }, user, org) : null,
    assignerCount(db, org),
    // People asking to join (Admins), as kept for a League.
    admin ? db.query<{ n: number }>("select count(*)::int as n from access_requests where org = $1", [org]).then((r) => r.rows[0].n) : 0,
  ]);
  // Coaches check-in: its gate staff (Gate Staff, Directors of Events, Admins), on a day its gyms have League games.
  const gate = user.actingBy ? null : await gateList(db, user, org, now);
  const gateWhere = gate ? await gateGyms(db, user, org) : null; // every gym, or a Center's
  const gateToday = gate && (gate.length > 0 || (await gamesAtGymsToday(db, org, now, gateWhere === "all" ? null : gateWhere)) > 0) ? gate : null;
  // Scores: games at its gyms (or of its own Leagues) up to today, for its Scorers, Owners and Admins.
  const scoreList = await scoreGames(db, user, org, now); // shown when viewing as someone too (Save off)
  const scoresLeft = scoreList?.filter((g) => g.homeScore === null && !g.forfeit).length ?? 0;
  // Scoresheets, then Scores (Earl, Dec 5): from the Friday before a Game Day a Scoresheets card sits where Scores goes;
  // once the day's first game at its gyms starts, the Scores card takes over, with the scoresheet links on it until
  // every game that day is entered. Scores never shows before a game has started.
  const today = easternDate(now);
  const sheetsWho = !!scoreList || hostsGames || (has("programs") && (programsArea || schedulingArea));
  const sheets = sheetsWho ? await scoresheetDay(db, org, now) : null;
  const startedAt = (g: { day: string; starts: string | null }) => (scoreOpensAt(g.day, g.starts)?.getTime() ?? Infinity) - SCORE_AFTER_MIN * 60_000;
  const gameDayStarted = !!sheets && sheets.day === today && !!sheets.firstStart && sheets.firstStart <= now;
  const todayLeft = scoreList?.filter((g) => g.day === today && g.homeScore === null && !g.forfeit).length ?? 0;
  const showSheets = !!sheets && !gameDayStarted;
  // Scores: on a Game Day once its first game starts; between Game Days only while a started game still needs a score.
  const startedLeft = !!scoreList?.some((g) => startedAt(g) <= now.getTime() && g.homeScore === null && !g.forfeit);
  const showScores = !!scoreList && (gameDayStarted || (!showSheets && startedLeft));
  const sheetLinks = (gyms: SheetGym[], day: string) => (
    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm dark:bg-amber-500/10">
      <span className="font-semibold">Scoresheets:</span>
      {gyms.map((g) => (
        <a
          key={g.key}
          href={`/print/scoresheets?day=${day}&gym=${encodeURIComponent(g.key)}`}
          target="_blank"
          rel="noopener"
          className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 dark:bg-zinc-900 dark:text-blue-400"
        >
          🖨 {g.name} ({g.games})
        </a>
      ))}
    </div>
  );
  // Officials (under Scores, only on a Game Day): today's games at its gyms, the officials on them, and what it owes each.
  const todayGames = scoreList?.filter((g) => g.day === easternDate(now)) ?? [];
  const reports: Awaited<ReturnType<typeof reportParts>> = lite ? [] : await reportParts(user, org, now);
  // 📌 Gym notes (lib/gym-notes.ts): the top card for its Facilities managers, when it has gyms.
  const notes = await gymNotes(db, user, org, now);
  const liveNotes = notes?.filter((g) => g.bullets?.length).length ?? 0;
  const todayRefs = todayGames.length
    ? await hostOfficials(
        db,
        todayGames.map((g) => g.id),
      ).catch((e) => {
        console.error("Game Day officials failed:", e);
        return [];
      })
    : [];
  const officiatingWait = officiating?.filter((r) => r.status === "pending").length ?? 0;
  const teamAlert =
    !lite &&
    // Its players on two teams against a League's rules: flashes to whoever manages its teams.
    ((clubTeams && openCount(metrics ? metrics.teamConflicts : teamsArea ? await orgConflicts(db, org, now) : []) > 0) ||
    (org === "thunder"
      ? !!alerts?.teams
      : (metrics
          ? metrics.duplicates.length
          : (
              await Promise.all([
                clubTeams ? orgDuplicates(db, org) : [],
                leagueTeams && teamsArea ? leagueDuplicates(db, { org, today: easternDate(now) }) : [],
              ])
            ).flat().length) > 0 || // two players with one number
        (metrics ? metrics.missing.length : clubTeams ? (await teamsMissing(db, org)).length : 0) > 0 ||
        (leagueTeams && (await leagueTeamsMissing(now)))));

  // The League programs its teams register for (Register ALL Teams; null unless they manage its teams).
  const regProgs = !clubTeams || lite
    ? null
    : org === "thunder"
      ? await thunderPrograms({ pool: db, now: () => now }, user)
      : await orgPrograms({ pool: db, now: () => now }, user, org);
  // League invoices with a balance due (its Open invoices card): only for those who manage its teams.
  // Past due ones are a warning in the Home card (the League's Owners: every organization's).
  const [invoices, pastDue, cart, pending] = await Promise.all([
    clubTeams && org !== "scenic-city" ? openInvoices(db, user, org) : [],
    (org === "scenic-city" ? owner : clubTeams) ? pastDueInvoices(db, user, org, now) : [],
    getCart({ pool: db, stripe: stripeApi(), now: () => now }, user, org),
    // Invoices requested from a cart, not paid yet (theirs, or their organization's); the League's are on its program.
    org === "scenic-city" ? [] : pendingInvoices({ pool: db, stripe: stripeApi(), now: () => now }, user, { org }),
  ]);
  // Each part's contents, by where its data is kept (see the imports).
  const invoicesDue = invoices.some((i) => !i.dueOn || i.dueOn < easternDate(now));
  const toRegister = regProgs?.programs.filter((p) => p.status === "open" && p.unregistered > 0).length ?? 0; // events with teams to register
  // Shown while an event is open with teams to register, or a coming Season has events they have no teams for yet.
  // + Create teams on each Season's card (Dec 31): another organization's city-wide Admins and Directors of Programs;
  // Thunder makes its Seasons' teams on its Teams card (+ and ⤴ Advance a team).
  const seasonTools =
    regProgs && org !== "thunder" && org !== "scenic-city" && (await teamScope(db, user, org as never)) === "all"
      ? await Promise.all([
          listOrgCoaches({ pool: db, now: () => now }, user, org),
          recAllowed(db, org, now),
          db.query<{ short: string }>("select coalesce(short_name, name) as short from organizations where slug = $1", [org]),
        ])
      : null;
  const createSeason =
    seasonTools &&
    ((seasonId: string, season: string) => (
      <CreateSeasonTeams
        org={org}
        season={seasonId}
        seasonName={season}
        add={
          <AddTeamPanel
            orgName={seasonTools[2].rows[0]?.short}
            me={{ value: `user:${user.coachId}`, firstName: user.firstName, lastName: user.lastName }}
            people={(seasonTools[0] ?? []).map((c) => {
              const [firstName, ...rest] = c.name.split(" ");
              return { value: `user:${c.id}`, firstName, lastName: rest.join(" "), detail: "Coach" };
            })}
            create={addTeamInSeason.bind(null, org, seasonId)}
            preK
            noRec={!seasonTools[1]}
          />
        }
      />
    ));
  const registerAll = (toRegister > 0 || !!regProgs?.programs.some((p) => p.registered + p.unregistered === 0)) && (
    <RegisterPrograms org={org} progs={regProgs!} createSeason={createSeason ?? undefined} />
  );
  // 📝 Register Teams needs them (Earl, Dec 31: clear how to register as soon as they log in): an open event with teams
  // to register, or an open one in a Season they have no teams in yet (create them first).
  const registerDue =
    toRegister > 0 || !!regProgs?.programs.some((p) => p.status === "open" && p.registered + p.unregistered === 0);
  const teamsBody = (
    <div className="space-y-4">
      {clubTeams &&
        !teamsInCenters &&
        (org === "thunder" ? <TeamSeasons searchParams={inner} /> : <OrgTeamsContent params={here} searchParams={inner} embedded />)}
      {leagueTeams && <ScenicTeamsContent searchParams={inner} embedded />}
    </div>
  );
  // CourtSync's parts (each for who may see it), gathered in one card inside Facilities.
  const officialsGroup = !!toOfficiate && (await officiatesGames(db, org)); // an Officials Group (not a League that officiates its gyms)
  const courtSync: CourtSyncParts = {
    host: hostsGames,
    documents: !!documents,
    league: leagueFacilities,
    noOfficials,
    officiating,
    officiatingWait,
    officialsGroup,
    gamesWait: officialsGroup ? ((await gamesAsks({ pool: db }, user, org)) ?? []).filter((r) => r.status === "pending").length : 0,
  };
  const facilitiesBody = (
    <div className="space-y-2">
      {ownGyms &&
        (org === "thunder" ? (
          facilitiesArea ? (
            <FacilitiesContent embedded />
          ) : (
            // A Director of Programs (no Facilities area): Gyms, Team Practice Facilities and Blackouts.
            <>
              <SubCard title="Gyms" action={<GymToolIcons org={org} />}>
                <GymToolPanels org={org} />
                <GymsContent embedded />
              </SubCard>
              <SubCard title="Team Practice Facilities">
                <TeamGymsContent />
              </SubCard>
              <SubCard title="Blackout Dates" action={<AddIcon id={BLACKOUT_ADD} label="Add blackout dates" />}>
                <BlackoutsContent embedded />
              </SubCard>
            </>
          )
        ) : (
          <OrgFacilitiesContent params={here} embedded />
        ))}
      {/* Everything CourtSync, in one card. */}
      <CourtSyncCard org={org} user={user} parts={courtSync} />
    </div>
  );
  // Members: a League keeps its Staff, Coaches and Officials as cards (Hosting Organizations and Officials Groups are in
  // Facilities → CourtSync); clubs
  // their Staff, Coaches, Players, Families and Officials (inside the part).
  const league = has("hosting-partners");
  const membersBody = league ? (
    <LeagueMembers
      user={user}
      org={org}
      admin={admin}
      asking={asking}
      coaches={teamsArea || programsArea}
      officials={officials && has("officials")}
    />
  ) : org === "thunder" ? (
    <MembersContent searchParams={inner} embedded />
  ) : (
    <OrgMembersContent params={here} searchParams={inner} embedded />
  );
  const showMembers = league
    ? admin || teamsArea || programsArea || (officials && has("officials")) || (has("programs") && schedulingArea)
    : admin || (has("team-building") && teamsArea) || playersArea || officials;

  // Asked to be removed as an Owner here: their own approval (never while viewing as them).
  const ownerRemovals = user.actingBy ? [] : (await myOwnerRemovals(db, user.coachId)).filter((x) => x.org === org);
  const news = await newsFor({ pool: db, now: () => now }, user.coachId, (await supportFor(user, org)).list);
  // A referee in this officials group (their level is their role here): their own games first.
  const refLevel = roles.find((r) => r.startsWith("Official:"))?.slice("Official:".length) ?? null;
  const cards: MemberCard[] = [
    ...(notConfirmed
      ? [
          {
            key: "confirmations",
            title: "📅 Game confirmations this week",
            count: confirmCount(weekList),
            alert: true,
            tint: "yellow" as const,
            wide: true,
            body: <WeekConfirmationsBody teams={weekList} />,
          },
        ]
      : []),
    ...(notes?.length
      ? [
          {
            key: "gym-notes",
            title: "📌 Gym notes",
            count: liveNotes ? `${liveNotes} posted` : "none posted",
            tint: liveNotes ? ("yellow" as const) : undefined,
            body: <GymNotesCard gyms={notes} viewOnly={!!user.actingBy} />,
          },
        ]
      : []),
    ...(refLevel
      ? [
          { key: "my-officiating", title: `My Games · ${refLevel}`, body: <MyOfficiatingCard user={user} /> },
          { key: "availability", title: "Availability", body: <MyAvailabilityCard user={user} org={org} /> },
        ]
      : []),
    ...(ownerRemovals.length
      ? [
          {
            key: "owner-removal",
            title: "Owner removal",
            count: "needs your approval",
            alert: true,
            body: <OwnerRemovalCard list={ownerRemovals.map((x) => ({ id: x.id, orgName: x.orgName, requestedBy: x.requestedBy }))} />,
          },
        ]
      : []),
    // The new site preview: roster changes to approve as their own card (Earl, Dec 21: League roster changes must be approved).
    // Only the League's (lite): another organization's are already in its At a Glance (Earl, Dec 21: shown twice).
    ...(preview && lite && rosterDiffs.length
      ? [
          {
            key: "roster-changes",
            title: "⚠ Roster changes to approve",
            count: `${rosterDiffs.length} team${rosterDiffs.length === 1 ? "" : "s"}`,
            alert: true,
            body: (
              <div className="space-y-2 p-3">
                <p className="text-xs text-zinc-500">
                  Each team&apos;s current roster against its League roster (locked at its 1st game). Approve a change to put it on the League roster.
                </p>
                <RosterDiffList list={rosterDiffs} />
              </div>
            ),
          },
        ]
      : []),
    // Home: uniform requests (Directors of Programs), the metrics (Owners and Admins), the schedule analysis (Scheduler).
    ...(metrics || requests || scheduler || pastDue.length || rosterDiffs.length || (weekList.length && !notConfirmed)
      ? [
          {
            key: "home",
            title: "At a Glance",
            count: pastDue.length ? `${pastDue.length} invoice${pastDue.length === 1 ? "" : "s"} past due` : undefined,
            alert: (todo?.open ?? 0) > 0 || (requests?.length ?? 0) > 0 || pastDue.length > 0 || rosterDiffs.length > 0,
            body: (
              <div className="space-y-3">
                {pastDue.length > 0 && <PastDueNotice list={pastDue} mine={org !== "scenic-city"} />}
                {requests && <UniformRequests list={requests} />}
                {weekList.length > 0 && !notConfirmed && <WeekConfirmations teams={weekList} />}
                {rosterDiffs.length > 0 && (
                  <SubCard title="⚠ Roster differences" count={`${rosterDiffs.length} team${rosterDiffs.length === 1 ? "" : "s"}`} warn>
                    <div className="space-y-2 p-3">
                      <p className="text-xs text-zinc-500">Each team&apos;s current roster against its League roster (locked at its 1st game).</p>
                      <RosterDiffList list={rosterDiffs} />
                    </div>
                  </SubCard>
                )}
                {metrics && (
                  <OrgMetricsWithVisits
                    user={user}
                    org={org}
                    m={metrics}
                    base={`/org/${org}`}
                    thunder={org === "thunder"}
                    now={now}
                    roster={teamsArea}
                    canAct={!user.actingBy}
                    canRemove={admin || teamsArea}
                  />
                )}
                {scheduler && <Analysis user={user} />}
              </div>
            ),
          },
        ]
      : []),
    // Its own teams (Thunder's or the organization's): the count, and how many aren't registered in any current event.
    // 📝 Register Teams: its own card (Dec 31), above Teams; red (and on top, in Needs your attention) while it needs them.
    ...(registerAll && !teamsInCenters
      ? [
          {
            key: "register-teams",
            title: "📝 Register Teams",
            count: toRegister ? `${toRegister} event${toRegister === 1 ? "" : "s"} open` : registerDue ? "create teams first" : undefined,
            // Yellow like What's New, not red (Earl, Dec 31: registering isn't a problem), with a note on what's open.
            tint: registerDue ? ("yellow" as const) : undefined,
            body: (
              <div className="space-y-3 p-3">
                {registerDue && <RegisterNote progs={regProgs!.programs} />}
                {registerAll}
              </div>
            ),
          },
        ]
      : []),
    ...((clubTeams && !teamsInCenters) || leagueTeams
      ? [
          {
            key: "teams",
            title: "Teams",
            // The League's teams for its Directors of Programs; a coach's own teams for a coach.
            count:
              leagueTeams && teamsArea
                ? await eventTeamsCount(db, org, now) // an organization that runs events: its events' teams
                : clubTeams
                  ? await teamsCount(org, now)
                  : await myLeagueTeamsCount(db, user.coachId),
            alert: teamAlert,
            body: teamsBody,
          },
        ]
      : []),
    // Game Days: each coming Game Day of the Leagues it plays in or hosts for, or runs: the
    // rules, scoresheets to print from the Friday before, the schedule at its gyms and its teams' games by grade.
    // The League itself (it runs programs): every game of its Leagues, for its Directors of Events or Schedulers and Admins.
    ...((has("programs") ? programsArea || schedulingArea : (teamsArea || facilitiesArea) && (clubTeams || hostsGames))
      ? [
          {
            key: "game-days",
            title: "Game Days",
            body: (
              <GameDaysCard org={org} now={now} scores={scoreList} viewOnly={!!user.actingBy} />
            ),
          },
        ]
      : []),
    // CourtGames: games its teams play in another league, for an officials group that accepted it (lib/outside-games).
    ...(has("games") && (admin || teamsArea || facilitiesArea || programsArea || schedulingArea)
      ? [{ key: "other-league-games", title: "🦓 Other league games", body: <OutsideGamesCard org={org} user={user} /> }]
      : []),
    // Invoices: League invoices with a balance due (whoever manages its teams), with View and Pay. Cart: what this person
    // picked to register here, not paid for yet (their own). The card is named for what's in it.
    ...(invoices.length || pending.length || cart.count || cart.gone.length
      ? [
          {
            key: "invoices",
            title:
              (invoices.length || pending.length) && (cart.count || cart.gone.length)
                ? "Invoices & Cart"
                : invoices.length || pending.length
                  ? "Invoices"
                  : "Cart",
            count:
              [
                ...(invoices.length ? [`${invoices.length} due`] : []),
                ...(pending.length ? [`${pending.length} pending`] : []),
                ...(cart.count ? [`${cart.count} in cart`] : []),
              ].join(" · ") || undefined,
            // A Pay later invoice isn't due for 30 days: red only once it's past (others are due now).
            alert: invoicesDue,
            tint: cart.count ? ("yellow" as const) : undefined, // something in the cart
            body: (
              <div className="space-y-3">
                {invoices.length > 0 && (
                  <SubCard title="Invoices" count={invoices.length} alert={invoicesDue} open>
                    <OpenInvoicesCard invoices={invoices} canPay={!user.actingBy && !!(await payee(db, stripeApi()))} today={easternDate(now)} />
                  </SubCard>
                )}
                {pending.length > 0 && (
                  <SubCard title="Pending invoices" count={pending.length} open>
                    <PendingInvoices list={pending} canAct={!user.actingBy} />
                  </SubCard>
                )}
                {(cart.count > 0 || cart.gone.length > 0) && (
                  <SubCard title="Cart" count={cart.count || undefined} open>
                    <CartList cart={cart} canPay={!user.actingBy} />
                  </SubCard>
                )}
              </div>
            ),
          },
        ]
      : []),
    // Programs: seasons players register for (CourtPlayers) and Leagues, Circuits and Tournaments teams register for.
    // A Scenic City League's Registrations (Owners) and Scheduler (Schedulers) are cards inside it.
    ...((has("player-registration") || has("team-registration") || has("programs")) &&
    (admin || eventsArea || programsArea || leagueMember || scheduler || (owner && scenicTeamRegs))
      ? [
          {
            key: "programs",
            title: "Programs",
            count: await programCount(org),
            // Its Scheduler: teams asking to come off a League's schedule, and games to correct.
            alert:
              !!scheduler &&
              (!!(await db.query("select 1 from scenic_schedule_removals where decision is null limit 1")).rowCount ||
                (metrics ? metrics.corrections : await gamesToCorrect(db, { org }, now)).length > 0),
            body: <ProgramsCard org={org} user={user} scheduler={scheduler} openProgram={typeof sp.program === "string" ? sp.program : null} />,
          },
        ]
      : []),
    // Financials: every transaction to an organization that runs programs (card payments, refunds, marked paid, invoices,
    // transfers), with each program's Invoices and In carts. Its Owners only (checked again in lib/financials).
    ...(owner && has("programs")
      ? [{ key: "financials", title: "Financials", body: <FinancialsCard user={user} org={org} openRegistrations={sp.open === "financials"} /> }]
      : []),
    // Discounts (Earl, Dec 26): team-count tiers and Discount Groups for team registrations. Owners and Directors of
    // Programs of an organization with Programs (checked again in lib/registration-discounts).
    ...((owner || programsArea) && has("programs")
      ? [{ key: "discounts", title: "Discounts", body: <DiscountsCard org={org} user={user} /> }]
      : []),
    // Registrations, several views: CourtEvents (Scenic City's programs) every registered team; CourtPlayers every
    // registered player. Its Owners only for now (checked again in lib/registrations-list).
    ...(!owner
      ? []
      : scenicTeamRegs
        ? [] // inside each program's card
        : has("player-registration")
          ? [{ key: "registrations", title: "Registrations", body: <RegistrationsCard user={user} org={org} kind="players" /> }]
          : []),
    // 💳 Fee payments (Earl, Dec 22): Spring team fees on payment plans, for Thunder's Directors of Programs, while any
    // plan has payments to come. Red while any is declined or late.
    ...(fees && (fees.open > 0 || fees.paid > 0)
      ? [
          {
            key: "fee-payments",
            title: "💳 Fee payments",
            count: fees.problems ? `${fees.problems} failed or late` : undefined,
            alert: fees.problems > 0,
            body: <FeePaymentsCard user={user} />,
          },
        ]
      : []),
    ...(practiceOn
      ? [
          {
            key: "schedule",
            title: "Practice",
            count: practice ? `${practice.thisWeek.booked} booked · ${practice.thisWeek.open} open this week` : undefined,
            body: (
              <div className="space-y-3">
                <HowPracticesWork gyms own={has("practice")} />
                <SubCard title="Practice Court Availability">
                  <SeasonContent embedded />
                </SubCard>
                {practice && (
                  <p className="text-sm text-zinc-600 dark:text-zinc-300">
                    This week: {practice.thisWeek.booked} booked, {practice.thisWeek.open} open · Next week: {practice.nextWeek.booked} booked,{" "}
                    {practice.nextWeek.open} open · {practice.blackoutDays} blackout day{practice.blackoutDays === 1 ? "" : "s"} in 30 days
                  </p>
                )}
                <PracticeContent
                  embedded
                  // only the week: `team` in the address is the Teams card's open team pages
                  searchParams={Promise.resolve(typeof sp.week === "string" ? { week: sp.week } : {})}
                  weekHref={(w) => `/org/${org}?open=schedule&week=${w}#schedule`}
                />
              </div>
            ),
          },
        ]
      : []),
    ...(uniformsOn
      ? [
          {
            key: "uniforms",
            title: "Uniforms",
            alert: !!alerts?.uniforms,
            // 🔍 search (current and past orders) and ⚙ the vendor's email and Cc (Directors of Programs), opened in the card.
            action: hasArea(user, "uniforms") ? (
              <span className="flex items-center gap-2">
                <UniformSearchIcon />
                {!user.actingBy && <VendorGear />}
              </span>
            ) : undefined,
            body: <UniformsContent embedded />,
          },
        ]
      : []),
    ...(tournamentsAs
      ? [
          {
            key: "tournaments",
            title: "Tournaments",
            count: tournamentsWaiting || undefined,
            alert: tournamentsWaiting > 0,
            action: user.actingBy ? undefined : (
              <AddIcon id={TOURNAMENT_ADD} label={tournamentsAs === "manage" ? "Add a tournament" : "Suggest a tournament"} />
            ),
            body: <TournamentsCard org={org} user={user} />,
          },
        ]
      : []),
    // CourtCenters: the organization's Centers and which teams are in each (Director of Centers; Owners too). A Center
    // Director sees their own Center (its gym, Directors, Scorer and Gate Staff).
    ...ownCenters.map((c) => ({
      key: `center-${c.id}`,
      title: c.name,
      body: <CentersBody org={org} user={user} sp={innerParams(sp)} tools={teamsInCenters} only={c.id} />,
    })),
    ...(centersShown && !ownCenters.length
      ? [
          {
            key: "centers",
            title: centersArea || teamsArea || myCenters.length > 1 ? "Centers" : "My Center",
            // Standing in for Teams: its 📣 and + (Add a Center, Import, Edit names) come from the body, like the Teams card's.
            action: teamsInCenters || user.actingBy || !centersArea ? undefined : <AddIcon id={CENTER_ADD} label="Add a Center" />,
            alert: (teamsInCenters && teamAlert) || centerNoDirector,
            body: <CentersBody org={org} user={user} sp={innerParams(sp)} tools={teamsInCenters} top={teamsInCenters ? registerAll : null} />,
          },
        ]
      : []),
    ...(ownGyms || anyCourtSync(courtSync) ? [{ key: "facilities", title: "Facilities", alert: courtSyncAlert(courtSync), body: facilitiesBody }] : []),
    // CourtPlaybook: the organization's own playbook and the plays its teams shared (Owners and Admins).
    ...(has("playbook") && admin ? [{ key: "playbook", title: "Playbook", body: <OrgPlaybookCard org={org} user={user} /> }] : []),
    ...(showMembers
      ? [
          {
            key: "members",
            title: "Members",
            // Join requests waiting, or CourtOfficials without an Assigner.
            alert: (metrics?.waiting.requests ?? 0) > 0 || asking > 0 || assigners === 0,
            body: membersBody,
          },
        ]
      : []),
    ...(gateToday
      ? [
          {
            key: "checkin",
            title: "Coaches check-in",
            count: gateToday.length,
            alert: gateToday.some((c) => !c.checkedInAt), // a coach waiting at the gate
            body: <GateCheckin org={org} start={gateToday} />,
          },
        ]
      : []),
    ...(toOfficiate
      ? [
          {
            key: "games",
            title: "Games to officiate",
            count: toOfficiate.games,
            alert: toOfficiate.soon > 0, // referee spots still open on games within 96 hours
            body: <GamesToOfficiateCard org={org} user={user} />,
          },
        ]
      : []),
    ...(showSheets
      ? [
          {
            key: "scoresheets",
            title: "Scoresheets",
            count: `${sheets!.gyms.reduce((n, g) => n + g.games, 0)} games`,
            body: (
              <div className="space-y-2">
                <p className="text-sm text-zinc-500">
                  {new Date(`${sheets!.day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" })}:
                  print a scoresheet for every game at your gyms. Scores open here once the first game starts.
                </p>
                {sheetLinks(sheets!.gyms, sheets!.day)}
              </div>
            ),
          },
        ]
      : []),
    ...(showScores
      ? [
          {
            key: "scores",
            title: "Scores",
            count: scoresLeft ? `${scoresLeft} to enter` : undefined,
            alert: scoresLeft > 0,
            body: (
              <>
                {/* Today's scoresheets stay a link here until every game today is entered. */}
                {gameDayStarted && todayLeft > 0 && sheetLinks(sheets!.gyms, sheets!.day)}
                <ScoresList games={scoreList!} today={today} viewOnly={!!user.actingBy} />
              </>
            ),
          },
        ]
      : []),
    ...(todayGames.length
      ? [
          {
            key: "officials-today",
            title: "Officials",
            count: todayRefs.length ? `${todayRefs.length} · ${money(todayRefs.reduce((n, o) => n + o.owed, 0))} owed` : "none assigned",
            body: <OfficialsDay officials={todayRefs} games={todayGames} />,
          },
        ]
      : []),
    // 📊 Reports (Earl, Dec 6): one card holding the reports each person sees, each opening in place: 🦓 Officiating
    // Report (Scenic City's, an officials group's, or a hosting site's at its gyms), then 📋 Game Day Report, then 💵 Officials' Pay.
    ...(reports.length
      ? [
          {
            key: "reports",
            title: "📊 Reports",
            count: reports.map((x) => x.summary).join(" · "),
            wide: true,
            body: (
              <div className="space-y-2">
                {reports.map((x) => (
                  <SubCard key={x.key} title={x.title} count={x.count} warn={x.warn}>
                    {x.body}
                  </SubCard>
                ))}
              </div>
            ),
          },
        ]
      : []),
    // What's New: highlighted from their next login until they open it, then for the rest of that login; after that it's in
    // Support. (Viewing as someone shows what they'd see, and marks nothing.)
    ...(news.show
      ? [
          {
            key: "news",
            title: "✨ What's New",
            count: news.highlight ? `Version ${news.fresh[0]}` : undefined,
            tint: news.highlight ? ("yellow" as const) : undefined,
            wide: true,
            body: (
              <WhatsNew
                releases={news.highlight ? news.releases.filter((r) => news.fresh.includes(r.version)) : news.releases.slice(0, 1)}
                fresh={news.fresh}
                seen
              />
            ),
          },
        ]
      : []),
    { key: "support", title: "Support", wide: news.show, alert: (metrics?.waiting.newChats ?? 0) > 0, body: <SupportCard user={user} org={org} /> },
  ];

  // The gate's Coaches check-in is open while a coach is waiting.
  // On a Game Day: Coaches check-in first, then Scoresheets or Scores, then Officials, then the rest (from the Friday before:
  // Scoresheets first).
  // 📊 Reports sits just above What's New (Earl, Dec 6): its place in the list of cards.
  const first = [...(gateToday || todayGames.length || showSheets ? ["gym-notes", "checkin", "scoresheets", "scores", "officials-today"] : [])];
  const top = cards.filter((c) => c.key === "confirmations"); // above everything while a team hasn't confirmed
  const ordered = [...top, ...first.flatMap((k) => cards.filter((c) => c.key === k)), ...cards.filter((c) => !first.includes(c.key) && !top.includes(c))];
  // Teams standing under Centers: a link to the Teams card (?open=teams) opens Centers.
  // (A Center Director's: their first Center's own card.)
  const centersKey = ownCenters.length ? `center-${ownCenters[0].id}` : "centers";
  const asked2 =
    openCard
      ?.split(",")
      .map((k) => ((k === "teams" && teamsInCenters) || (k === "centers" && ownCenters.length) ? centersKey : k))
      .join(",") ?? null;
  const open = asked2 ?? (gateToday?.some((c) => !c.checkedInAt) ? "checkin" : null);
  return { cards: ordered, open };
}

// A League's teams in its current programs still missing something: a Head Coach's cell or email, or (a team from an
// organization on CourtCaptain) its roster. Home's Teams card flashes.
async function leagueTeamsMissing(now: Date): Promise<boolean> {
  const r = await db.query(
    `select 1 from scenic_teams t left join users c on c.coach_id = t.coach_id
      where exists (select 1 from scenic_registrations r join scenic_programs p on p.id = r.program_id
                     where r.team_id = t.id and r.removed_by is null and p.ends_on >= ($1::timestamptz at time zone 'America/New_York')::date)
        and ((t.coach_id is null and t.coach_first is not null) or (t.coach_id is not null and c.email is null)
             or (t.org_team_id is not null and not exists (select 1 from org_team_players x where x.team_id = t.org_team_id))
             or (t.thunder_team_id is not null and not exists (select 1 from team_players x where x.team_id = t.thunder_team_id)))
      limit 1`,
    [now],
  );
  return !!r.rowCount;
}

// The schedule analysis (Admins and Schedulers; checked in the lib).
async function Analysis({ user }: { user: SessionUser }) {
  const days = await scheduleAnalysis({ pool: db, now: () => new Date() }, user);
  return days ? <ScheduleAnalysis days={days} /> : <p className="text-sm text-zinc-500">No upcoming Game Days.</p>;
}

// A League's Members: Staff (Admins), Coaches (Teams or Programs) and its own Officials. (Hosting Organizations and
// Officials Groups are in Facilities → CourtSync.) Also the League page preview's 👥 Manage Members.
export function LeagueMembers({
  user,
  org,
  admin,
  asking,
  coaches,
  officials,
  viewAsNext,
}: {
  user: SessionUser;
  org: OrgSlug;
  admin: boolean;
  asking: number;
  coaches: boolean;
  officials: boolean;
  viewAsNext?: string; // the League page preview: its coaches' 👁 View as lands there
}): ReactNode {
  return (
    <div className="space-y-2">
      {admin && (
        <SubCard title="Staff" count={asking ? `${asking} waiting` : undefined} alert={asking > 0}>
          <ScenicUsersContent embedded />
        </SubCard>
      )}
      {coaches && (
        <SubCard title="Coaches">
          <ScenicCoachesContent embedded viewAsNext={viewAsNext} />
        </SubCard>
      )}
      {officials && (
        <SubCard title="Officials">
          <OfficialsCard org={org} user={user} />
        </SubCard>
      )}
    </div>
  );
}

// The Centers card's inside (lib/centers.ts), built when it's opened.
// Each Center's teams show as on the Teams card (by gender and grade, each team's row with its warnings; its Center is
// changed in Edit team on its page); a Center whose teams aren't all theirs to see keeps the plain list.
// `tools`: it stands in for the Teams card (every team in a Center): the Teams card's 📣 and + on its title line, `top`
// (Register ALL Teams) and the organization's Warnings first, Recent imports last.
async function CentersBody({
  org,
  user,
  sp,
  tools = false,
  top = null,
  only = null,
}: {
  only?: string | null; // one Center, as its own Home card (a Center Director's)
  org: OrgSlug;
  user: SessionUser;
  sp: Record<string, string | string[] | undefined>;
  tools?: boolean;
  top?: ReactNode;
}) {
  const [all, who, d] = await Promise.all([centersView(db, user, org), isOrgAdmin(db, user.coachId, org), loadOrgTeams(user, org, sp)]);
  if (!all) return null;
  const view = only ? { ...all, centers: all.centers.filter((c) => c.id === only), unplaced: [] } : all;
  if (only && !view.centers.length) return null;
  // Warnings and + Add a team: for whoever runs these teams (as on the Teams card); worked out once, then per Center.
  const runs = !!d?.list.canManage && !user.actingBy;
  const w = d?.list.canManage ? await orgTeamWarnings(db, org, new Date()) : null;
  const seen = new Map((d?.list.teams ?? []).map((t) => [t.id, t]));
  const rows: Record<string, ReactNode> = {};
  const adds: string[] = [];
  const alerts: string[] = [];
  for (const [key, list, people] of [...view.centers.map((c) => [c.id, c.teams, c.people] as const), ["", view.unplaced, []] as const]) {
    if (!d || !list.every((t) => seen.has(t.id))) continue;
    const add = runs && key !== "" && (d.list.cityWide || view.centers.some((c) => c.id === key));
    // Red while any of its teams has a warning (its Warnings card, or a team's own row), like the Teams card.
    const mine =
      w && list.length > 0
        ? warningsFor(
            w,
            org,
            list.map((t) => t.id),
          )
        : null;
    if ((mine?.teams ?? 0) > 0 || list.some((t) => d.warn(seen.get(t.id)!))) alerts.push(key);
    if (add) adds.push(key);
    rows[key] = (
      <div className="space-y-2">
        {add && (
          <CardPanel id={centerAddTeam(key)} className="pb-1">
            <AddTeamPanel
              orgName={d.o.short || d.o.name}
              me={{ value: `user:${user.coachId}`, firstName: user.firstName, lastName: user.lastName }}
              people={people.map((p) => {
                const [firstName, ...rest] = p.name.split(" ");
                return { value: p.id, firstName, lastName: rest.join(" "), detail: "Coach" };
              })}
              create={addTeamToCenter.bind(null, org, key)}
              preK
              noRec={!d.recOk}
              href={`/org/${org}/teams/`}
            />
          </CardPanel>
        )}
        {mine && list.length > 0 && <WarningsView w={mine} base={`/org/${org}`} />}
        {list.length > 0 ? (
          <TeamsByLevel teams={list.map((t) => seen.get(t.id)!)} view={d.view} grade={d.grade} warn={d.warn} row={(t) => d.row(t)} />
        ) : (
          <p className="text-sm text-zinc-500">No teams yet.{add ? " Tap + to add one." : ""}</p>
        )}
      </div>
    );
  }
  const card = (
    <CentersCard
      org={org}
      view={view}
      seesWho={who}
      rows={rows}
      adds={adds}
      alerts={alerts}
      viewAs={who && !user.actingBy ? user.coachId : null}
      resets={[
        ...(await resetIds(
          db,
          user,
          org,
          view.centers.flatMap((c) => [...c.directors, ...c.staff].map((x) => x.id)),
        )),
      ]}
      flat={!!only}
    />
  );
  if (!d) return card;
  // One Center's card: 📣 to its teams' coaches on its title line; its Warnings are in its Teams.
  if (only) {
    const ids = new Set(view.centers[0].teams.map((t) => t.id));
    const coaches = d.tools.coaches && !user.actingBy ? { ...d.tools.coaches, text: d.tools.coaches.text.filter((t) => ids.has(t.id)) } : null;
    return (
      <div className="space-y-3">
        {coaches && coaches.text.length > 0 && (
          <PageMenus slot={`card-slot-center-${only}`} title={null} menus={teamMenus({ ...coaches, alert: null, chatKey: null }, null)} />
        )}
        {card}
      </div>
    );
  }
  if (!tools) return card;
  // The + menu: Add a Center (Director of Centers), Import teams and Edit team names (city-wide); never a team with no Center.
  const more = view.manage && !user.actingBy ? [{ key: "center", label: "＋ Add a Center", panel: <AddCenterPanel org={org} /> }] : [];
  const plus: TeamAddTools | null = d.tools.add ? { ...d.tools.add, add: undefined, more } : more.length ? { more } : null;
  const hasPlus = !!plus && (more.length > 0 || !!plus.import || !!plus.names);
  return (
    <div className="space-y-3">
      <PageMenus
        slot="card-slot-centers"
        title={<PageTitle title="Centers" subtitle={teamMix(d.list.teams)} />}
        menus={teamMenus(user.actingBy ? null : d.tools.coaches, hasPlus ? plus : null)}
      />
      {top}
      {w && d.list.teams.length > 0 && (
        <WarningsView
          w={warningsFor(
            w,
            org,
            d.list.teams.map((t) => t.id),
          )}
          base={`/org/${org}`}
        />
      )}
      {card}
      {d.list.cityWide && <RecentImports imports={d.tools.imports} />}
    </div>
  );
}

// 📊 Reports' parts, each for who may see it (also the League page preview's 📊 Reports).
export type ReportPart = { key: string; title: string; count: string; summary: string; warn?: boolean; body: React.ReactNode };
export async function reportParts(user: SessionUser, org: OrgSlug, now: Date): Promise<ReportPart[]> {
  // Officiating Review (lib/official-review.ts): Scenic City's Home, Earl only while the data is checked.
  const review = org === "scenic-city" ? await officialReview(db, user) : null;
  // Teams whose Head Coach hasn't rated a played game (Earl only, with the review).
  const unrated = review ? await unratedTeams(db, user, now) : null;
  // A hosting site's staff: the officiating at its own gyms (the Facilities part of it).
  const hostReview = review ? null : await hostFacilityReview(db, user, org);
  // An officials group (CourtOfficials): its Owners, Admins and Director of Officials see the review for its own officials.
  const crewReview = org === "scenic-city" ? null : await groupReview(db, user, org);
  // 📋 Game Day Report (lib/gameday-report.ts): the League's Owners, Admins and Directors of Events (every gym), a hosting
  // site's staff (its gyms); from the first tip-off of the latest Game Day for 7 days. A problem never breaks Home.
  const report = await gameDayReport(db, user, org, now).catch((e) => {
    console.error("Game Day Report failed:", e);
    return null;
  });
  // 💵 Officials' Pay by date (lib/official-pay-report.ts): a hosting site's staff (its gyms), a Center's (theirs).
  const pay = await officialPayReport(db, user, org, now).catch((e) => {
    console.error("Officials' Pay report failed:", e);
    return null;
  });
  // 📰 Published Games (lib/published-report.ts): the League's, those who see the Scheduler.
  const published = org === "scenic-city" ? await publishedDays(db, user, now).catch((e) => {
    console.error("Published Games report failed:", e);
    return null;
  }) : null;
  // 📈 REC teams that may belong in COMP (lib/rec-to-comp.ts): the League's, those who see the Scheduler.
  const recComp = org === "scenic-city" ? await recToCompReport(db, user, now).catch((e) => {
    console.error("REC to COMP report failed:", e);
    return null;
  }) : null;
  const recCount = recComp ? recComp.reduce((n, p) => n + p.teams.length, 0) : 0;
  // 📊 Game quality by week (lib/game-quality.ts): the League's, those who see the Scheduler.
  const quality = org === "scenic-city" ? await gameQualityReport(db, user, now).catch((e) => {
    console.error("Game quality report failed:", e);
    return null;
  }) : null;
  const latestQ = quality?.[0]?.days[0];
  // 📲 Home screen app (lib/home-screen.ts): CourtCaptain staff, every organization's Home (the numbers are everyone's).
  const homeScreen = (await isPlatformAdmin(db, user.coachId))
    ? await homeScreenReport(db, now).catch((e) => {
        console.error("Home screen report failed:", e);
        return null;
      })
    : null;
  const reportFlags = report ? report.gyms.filter((g) => gymFlags(g).length).length : 0;
  const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  // 📊 Reports' parts, in order (the card's count lists each one's summary).
  const reports: ReportPart[] = [
    ...(review
      ? [
          {
            key: "official-review",
            title: "🦓 Officiating Report",
            count: review.votes ? `${review.votes} votes · ${review.average.toFixed(2)} avg` : "no ratings yet",
            summary: review.votes ? `Officiating ${review.average.toFixed(2)} avg` : "Officiating",
            body: <OfficialReview r={review} unrated={unrated} />,
          },
        ]
      : []),
    ...(crewReview
      ? [
          {
            key: "group-review",
            title: "🦓 Officiating Report",
            count: crewReview.votes ? `${crewReview.officials.length} of our officials · ${crewReview.votes} votes` : "no ratings yet",
            summary: crewReview.votes ? `Officiating ${crewReview.votes} votes` : "Officiating",
            body: (
              <OfficialReview
                r={crewReview}
                note="Our officials' games only, measured against the whole League. Head Coaches rate each game's officiating 1-5; coaches are never named."
              />
            ),
          },
        ]
      : []),
    ...(hostReview
      ? [
          {
            key: "host-review",
            title: "🦓 Officiating Report: our gyms",
            count: `${hostReview.votes} votes`,
            summary: `Officiating ${hostReview.votes} votes`,
            body: <HostOfficialReview r={hostReview} />,
          },
        ]
      : []),
    ...(report
      ? [
          {
            key: "gameday-report",
            title: "📋 Game Day Report",
            count: `${shortDay(report.day)} · ${reportFlags ? `${reportFlags} of ${report.gyms.length} gyms to look at` : "all set"}`,
            summary: `Game Day ${shortDay(report.day)}${reportFlags ? `: ${reportFlags} to look at` : ""}`,
            warn: reportFlags > 0,
            body: <GameDayReport r={report} org={org} />,
          },
        ]
      : []),
    ...(published?.length
      ? [
          {
            key: "published-games",
            title: "📰 Published Games",
            count: `${published.length} date${published.length === 1 ? "" : "s"}`,
            summary: "Published Games",
            body: <PublishedReport days={published} />,
          },
        ]
      : []),
    ...(quality?.length && latestQ
      ? [
          {
            key: "game-quality",
            title: "📊 Game quality by week",
            count: `${shortDay(latestQ.day)}: avg margin ${latestQ.all.avgMargin ?? "—"}${latestQ.fair ? ` · ${latestQ.fair.even} even` : ""}`,
            summary: `Game quality ${shortDay(latestQ.day)}`,
            body: <GameQualityReport programs={quality} />,
          },
        ]
      : []),
    ...(homeScreen
      ? [
          {
            key: "home-screen",
            title: "📲 Home screen app",
            count: homeScreen.devices ? `${homeScreen.usingApp} of ${homeScreen.devices} phones use it` : "nothing yet",
            summary: `Home screen ${homeScreen.usingApp}/${homeScreen.devices}`,
            body: <HomeScreenReport r={homeScreen} />,
          },
        ]
      : []),
    ...(recComp?.length
      ? [
          {
            key: "rec-to-comp",
            title: "📈 REC teams for COMP?",
            count: recCount ? `${recCount} team${recCount === 1 ? "" : "s"} to look at` : "none yet",
            summary: `REC for COMP${recCount ? `: ${recCount}` : ""}`,
            body: <RecToCompReport programs={recComp} />,
          },
        ]
      : []),
    ...(pay
      ? [
          {
            key: "official-pay",
            title: "💵 Officials' Pay",
            count: `${payDate(latestPay(pay))}: ${money(latestPay(pay).owed)}`,
            summary: `Officials' Pay ${money(latestPay(pay).owed)}`,
            body: <OfficialPayReport days={pay} />,
          },
        ]
      : []),
  ];
  return reports;
}

// 📝 Register Teams' note (Earl, Dec 31): the events open for their teams now, and the Seasons they need teams for first.
function RegisterNote({ progs }: { progs: { name: string; status: string; registered: number; unregistered: number; season: string | null }[] }) {
  const open = progs.filter((p) => p.status === "open" && p.unregistered > 0).map((p) => p.name);
  const need = [...new Set(progs.filter((p) => p.status === "open" && p.registered + p.unregistered === 0).map((p) => p.season ?? "another Season"))];
  return (
    <div className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-100 dark:ring-amber-800">
      {open.length > 0 && (
        <p>
          <strong>Open for your teams now:</strong> {open.join(", ")}. Tap Register teams on one and check your teams.
        </p>
      )}
      {need.map((s) => (
        <p key={s} className={open.length ? "mt-1" : ""}>
          <strong>{s}</strong> events are open too: open its card and tap + Create teams to make your {s} teams first.
        </p>
      ))}
    </div>
  );
}
