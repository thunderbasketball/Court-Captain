import { leaveRequests } from "@/lib/tryout-withdraw";
import type { TeamOnly } from "@/lib/team-parts";
import PaidNotice from "../../../../PaidNotice";
import { teamCart } from "../../../../cart/teamCart";
import { Suspense } from "react";
import { HeaderOutline, TeamOutline } from "../../../../PageOutline";
import type { SessionUser } from "@/lib/auth/service";
import { notFound, redirect } from "next/navigation";
import { currentUser, devBypass } from "@/lib/auth/server";
import { hasFeature } from "@/lib/features";
import { HeadCoachEmailButton, StaffEdit, WaitingCoachButton } from "../../../../CoachContactTools";
import { requireFeature } from "@/lib/features-server";
import { db } from "@/lib/db";
import { resetIds } from "@/lib/login-reset";
import { teamLeagues } from "@/lib/league-rules";
import { gradesText } from "@/lib/event-names";
import { gradeLabel } from "@/lib/grades";
import { formatCell } from "@/lib/phone";
import { currentContexts } from "@/lib/contexts-server";
import { upcomingForTeam } from "@/lib/practice/schedule";
import { BookPracticesButton, BookPracticesPanel } from "../../../../BookPractices";
import { canChangeOwnPractices, ownPracticeLocations, upcomingOwnPractices } from "@/lib/team-practices";
import TeamPractices from "../../../../TeamPractices";
import HowPracticesWork from "../../../../HowPracticesWork";
import { canEvaluate, listEvaluations } from "@/lib/evaluations";
import { listRoster, rosterCandidates } from "@/lib/rosters";
import { teamOffers } from "@/lib/roster-offers";
import OfferPayButtons from "./OfferPayButtons";
import { planLabels } from "@/lib/fee-charges";
import { paidPayments } from "@/lib/fee-refunds";
import { PaidList } from "../../../../FeePaymentsCard";
import { parentSlots } from "@/lib/player-parents";
import PlayerParents from "../../players/PlayerParents";
import { canUnlockUniforms, listUniforms, uniformsMissing } from "@/lib/uniforms";
import { uniformSettings } from "@/lib/uniform-settings";
import { listFormations, listPlays, orgLibrary } from "@/lib/playbook";
import PlaybookCard from "../../../../PlaybookCard";
import { playbookPanel } from "@/lib/play-kinds";
import { AddIcon } from "../../../../CardIcons";
import { getTeam, personOptions, rosterParentOptions } from "@/lib/teams";
import EligibleChip, { bornLabel } from "../../../../EligibleChip";
import { rosterIssue, schoolYearOf } from "@/lib/eligibility";
import { orgGradeRules } from "@/lib/grade-rules";
import ParentViewButton from "../../../../parent-view/ParentView";
import { MAX_GROUP_TEXT } from "@/lib/group-text";
import AppHeader from "../../../../AppHeader";
import SubCard from "../../../../SubCard";
import { PracticeContent } from "../../practice/content";
import SharedTeamPage, { type TeamStaffRow } from "../../../../TeamPage";
import SpringEventsCard from "../../../../tournaments/SpringEvents";
import { springEvents } from "@/lib/team-events";
import { teamLogo } from "@/lib/team-logos";
import { Chip, EmailLink, PhoneLink } from "../../../../ui";
import AvailablePlayers from "./AvailablePlayers";
import UniformsBoard from "./UniformsBoard";
import HowUniformsWork from "../../uniforms/HowUniformsWork";
import { AddPlayersButton, RemovePlayerButton } from "./RosterTools";
import { scheduledGames } from "@/lib/scenic-games";
import { leagueRosters } from "@/lib/roster-snapshot";
import { teamRosterDiffs } from "@/lib/roster-variance";
import { leaguePrograms } from "@/lib/scenic-team-page";
import MarkedLeagueRosters from "../../../../league-roster/MarkedLeagueRosters";
import { teamRequests } from "@/lib/schedule-requests";
import LeagueRegistrations from "../../../../LeagueRegistrations";
import { easternDate } from "@/lib/time";
import { ScheduleList } from "../../../../LeagueGames";
import { teamScrimmages } from "@/lib/scrimmages";
import NextSevenDays from "../../../../NextSevenDays";
import { myPlayers, rsvpsFor, takesAttendance } from "@/lib/event-attendance";
import { AddStaffButton, AddStaffPanel, DeleteTeamButton, RemoveStaffButton, TeamEditForm } from "./TeamEditor";
import { hasArea, isOrgOwner, isThunderAdmin, seesWho } from "@/lib/org-admin";
import { deleteBlock } from "@/lib/schedule-removal";

// A Thunder team's page: on its own address, or (`embedded`) inside its row on the Teams list (no header, no ← Teams).
export async function ThunderTeamView({
  id,
  searchParams = Promise.resolve({}),
  embedded = false,
  only,
}: {
  id: string;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
  embedded?: boolean;
  only?: TeamOnly; // just that card (the new site's ⚙️; Earl, Dec 21)
}) {
  const user = await currentUser();
  if (!user) redirect(devBypass ? "/dev-login" : "/login");
  const deps = { pool: db, now: () => new Date() };
  const teamOf = getTeam(deps, user, id);
  const contextsOf = currentContexts(user);
  teamOf.catch(() => {});
  contextsOf.catch(() => {});
  if (embedded) {
    if (!(await hasFeature(db, "thunder", "team-building"))) return null;
  } else await requireFeature("thunder", "team-building");
  const team = await teamOf;
  if (!team) {
    if (embedded) return null;
    notFound();
  }
  // Shown as the role the person switched to: a team chip shows the team as that role sees it,
  // even for the Director; otherwise the Director sees everything.
  const { active } = await contextsOf;
  const asDirector = hasArea(user, "teams") && !(active?.key === `team:${team.id}` && team.myRoles.length > 0);
  const body = <TeamBody user={user} team={team} asDirector={asDirector} searchParams={searchParams} embedded={embedded} only={only} />;
  if (embedded) return body;
  // Who may see it is settled above; the header and the team then each show as soon as they're ready.
  return (
    <>
      <Suspense fallback={<HeaderOutline />}>
        <AppHeader user={user} tab="teams" context={asDirector ? "director" : `team:${team.id}`} />
      </Suspense>
      <Suspense fallback={<TeamOutline />}>{body}</Suspense>
    </>
  );
}

async function TeamBody({
  user,
  team,
  asDirector,
  searchParams,
  embedded,
  only,
}: {
  user: SessionUser;
  team: NonNullable<Awaited<ReturnType<typeof getTeam>>>;
  asDirector: boolean;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  embedded: boolean;
  only?: TeamOnly;
}) {
  const deps = { pool: db, now: () => new Date() };
  const canEditTeam = asDirector && team.canEditTeam;
  const canEditStaff = asDirector || team.myRoles.includes("HeadCoach") || team.myRoles.includes("AsstCoach"); // an assistant: Manager, Team Parent
  const ref = { org: "thunder" as const, teamId: team.id };
  const canBook = asDirector || team.myRoles.some((r) => r !== "TeamParent");
  // Its copy in the League (matchups and schedule requests are made for it), and its schedule requests (its coaches).
  const copyOf = db
    .query<{ id: string }>("select id::text from scenic_teams where thunder_team_id = $1", [team.id])
    .then((r) => r.rows[0]?.id ?? null);
  const requestsOf = copyOf.then((copy) => teamRequests(deps, user, copy));
  // Started now, beside everything else, and waited for where they're used (Earl, Dec 25: one after another was slow).
  const soon = <T,>(p: Promise<T>) => {
    p.catch(() => {}); // still throws where it's awaited
    return p;
  };
  const tid = String(team.id);
  const offersOf = soon(teamOffers(db, tid, new Date()));
  const plansOf = soon(planLabels(db, tid, new Date()));
  const leavingOf = soon(leaveRequests(db, tid));
  const refundsOf = soon(
    (user.actingBy ? Promise.resolve(false) : isOrgOwner(db, user.coachId, "thunder")).then(async (owner) => (owner ? ((await paidPayments(db, user, tid)) ?? []) : [])),
  );
  const leagueOf = soon(
    copyOf.then(async (copy) => {
      const list = await leagueRosters({ pool: db, now: () => new Date() }, user, copy); // locked at its 1st game in a League
      const [diffs, regs] = await Promise.all([
        list.length ? teamRosterDiffs(db, user, copy, new Date()) : [], // where the roster differs from its League roster
        copy ? leaguePrograms(db, copy) : [], // what it's registered in
      ]);
      return { list, diffs, regs };
    }),
  );
  const logoOf = soon(teamLogo(db, user, "thunder", tid));
  const springOf = soon(springEvents({ pool: db, now: () => new Date() }, user, tid)); // CourtCredit: a Spring team's events
  const blockOf = soon(canEditTeam ? deleteBlock(db, "thunder", tid, new Date()) : Promise.resolve(null));
  const resetOf = soon(resetIds(db, user, "thunder", team.staff.map((s) => s.coachId)));
  const cartOf = soon(embedded ? Promise.resolve(null) : teamCart(user, "thunder"));
  const leaguesOf = soon(teamLeagues(db, "thunder", [tid], new Date()));
  // Everything below is read side by side (one after another made the page slow); each piece is explained where it's used.
  const [
    options,
    practices,
    roster,
    candidates,
    mayEvaluate,
    { rules: gradeRules },
    who,
    games,
    own,
    scrimsByTeam,
    canOwn,
    myKids,
    [uniformsOn, chatOn],
    missingUniforms,
    plays,
    staffTakes,
    sp,
  ] = await Promise.all([
    // Only the Director picks from the full user and volunteer lists; a head coach adds people by cell number.
    asDirector ? personOptions(deps, user) : null,
    upcomingForTeam(deps, team.id),
    listRoster(deps, user, team.id),
    asDirector ? rosterCandidates(deps, user, team.id) : [],
    canEvaluate(db, user, team.id),
    orgGradeRules(db, "thunder", new Date()), // set in the organization's gear
    // Who did it (Created by, Added by, Rostered by, booked by) shows only to Owners and Admins.
    seesWho(db, user, "thunder"),
    // Its Scenic City League games (opponent, time and gym once scheduled): matchups are made for its copy there.
    copyOf.then(async (copy) => (copy ? ((await scheduledGames(db, [copy]))[copy] ?? []) : [])),
    // Its own-gym practices (a place the team found itself: any time and length, no limits), with the booked ones.
    upcomingOwnPractices(deps, ref, 12),
    // Its scrimmages (another Thunder team, an outside team, or TBD), on Next 10 days and Games.
    teamScrimmages(deps, "thunder", [team.id]),
    canChangeOwnPractices(db, user, ref),
    // Staff whose own children are on the team answer ✓ / ✗ for them in Next 10 days (as their parent).
    myPlayers(db, user, ref), // shown while viewing as them too (view only)
    Promise.all([hasFeature(db, "thunder", "uniforms"), hasFeature(db, "thunder", "chat")]),
    uniformsMissing(deps, team.id), // Uniforms: its title flashes red while anything is missing
    // Its playbook (CourtPlaybook): its coaches and the Directors of Programs; null for anyone else.
    listPlays(deps, user, ref),
    takesAttendance(db, user, ref),
    searchParams,
  ]);
  const scrims = scrimsByTeam[team.id] ?? [];
  const players = roster ?? [];
  // Spring offers (Earl, Dec 22): open and accepted, for its staff and Directors of Programs, apart from its roster.
  const offers = roster ? await offersOf : [];
  // Spring players on a payment plan (Earl, Dec 22): "Plan 2 of 4", or Late in red.
  const plans = roster ? await plansOf : new Map<string, { label: string; late: boolean }>();
  // Ask to leave (Earl, Dec 25): a parent asked for their Spring player to come off this team.
  const leaving = roster ? await leavingOf : new Map<string, { by: string; at: string; reason: string | null }>();
  // Refunds (Earl, Dec 24): each rostered player's fee payments, with Refund, for Thunder's Owners.
  const refunds = roster ? await refundsOf : [];
  const shortDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
  const schoolYear = schoolYearOf(easternDate(new Date())); // for each player's grade eligibility
  const issue = rosterIssue(team.grades, players, schoolYear, gradeRules); // "1 Too old": the Players card's title turns red
  // Every parent's cell and email once, for one group text or email to the team's families. A group text holds 19
  // numbers at most: more than that, one cell per player (the first parent with one); still more, it splits into texts.
  const allParentCells = [...new Set(players.flatMap((p) => p.parents.flatMap((g) => (g.cell ? [g.cell] : []))))];
  const onePerPlayer = allParentCells.length > MAX_GROUP_TEXT;
  const parentCells = onePerPlayer
    ? [...new Set(players.flatMap((p) => p.parents.flatMap((g) => (g.cell ? [g.cell] : [])).slice(0, 1)))]
    : allParentCells;
  const parentEmails = [...new Set(players.flatMap((p) => p.parents.flatMap((g) => (g.email ? [g.email.toLowerCase()] : []))))];
  const [copy, requests] = await Promise.all([copyOf, requestsOf]); // already loading beside the rest
  const { list: leagueRosterList, diffs: rosterDiffs, regs } = await leagueOf; // its League rosters, differences, registrations
  const published = games.filter((g) => g.published); // the Games card: only once its League's schedule is published
  // Owners and Admins: 👁 View as on the team's staff, even while on the team's own chip; who they may view is checked again
  // when they tap it. Players' parents: 👁 what that parent sees, for the team's coaches and the organization's directors.
  const seesParents = hasArea(user, "teams", "players") || team.myRoles.includes("HeadCoach") || team.myRoles.includes("AsstCoach");
  const admin = isThunderAdmin(user) && !user.actingBy;
  // One page: the team's card on top, then Staff, Players, Available players, Uniforms and Practices as cards that open
  // when tapped (no tabs). An old link with ?tab=roster (or uniforms, practices, staff) opens that card.
  const requested = sp.tab;
  const week = typeof sp.week === "string" ? sp.week : undefined; // the Full schedule's week
  const opened = typeof requested === "string" ? requested : "";
  // The second round: what needs the first (players, practices, plays, Uniforms on), again side by side.
  const [available, uniformsAndUnlock, library, formations, ownLocations, rsvps, parentOptions, parentsOf] = await Promise.all([
    // Available players: still eligible (not on any team), for the coaches to star and evaluate.
    mayEvaluate
      ? listEvaluations(deps, user, team.id).then((l) => (l ?? []).filter((c) => c.registered && !c.rosteredOn.length))
      : null,
    uniformsOn ? Promise.all([listUniforms(deps, user, team.id), canUnlockUniforms(db, user, team.id), uniformSettings(db, "thunder")]) : null,
    plays ? orgLibrary(deps, user, "thunder", team.id) : null, // to copy from
    plays ? listFormations(deps, user, ref) : null, // its own Base Formations
    canOwn ? ownPracticeLocations(deps, ref) : [],
    rsvpsFor(
      db,
      ref,
      [
        ...practices.map((p) => ({ kind: "slot" as const, id: p.id })),
        ...own.map((p) => ({ kind: "own" as const, id: p.id })),
        ...published.map((g) => ({ kind: "game" as const, id: g.id })),
        ...scrims.map((x) => ({ kind: "scrimmage" as const, id: x.id })),
      ],
      myKids.map((p) => p.player),
    ),
    canEditStaff ? rosterParentOptions(deps, team.id) : [],
    // Its staff (any role) and the Directors add a player's missing parent.
    asDirector || team.myRoles.length ? parentSlots(db, user, players.map((p) => p.registrantId)) : null,
  ]);
  const [uniforms, canUnlock, uniformSet] = uniformsAndUnlock ?? [null, false, null];
  const uniformSizes = uniformSet?.sizes;
  // Each player's uniform number (with Uniforms), shown before their name on the Roster.
  const number = new Map((uniforms ?? []).flatMap((u) => (u.number ? [[u.registrantId, u.number] as const] : [])));
  // A parent's "Needs a uniform? Yes" in My family (CourtUniforms step 3), shown on the Roster too.
  const parentNeeds = new Map((uniforms ?? []).flatMap((u) => (u.parentAnswer === "yes" ? [[u.registrantId, u.parentSize] as const] : [])));

  const [logo, spring, block, resetList, cart, leaguesByTeam] = await Promise.all([logoOf, springOf, blockOf, resetOf, cartOf, leaguesOf]);
  return (
    <>
      {/* Back from paying: what was booked. */}
      {!embedded && (
        <Suspense fallback={null}>
          <PaidNotice />
        </Suspense>
      )}
      <SharedTeamPage
        only={only}
        org="thunder"
        logo={{ url: logo.logo, kind: "thunder", id: String(team.id), canSet: logo.canSet }}
        embedded={embedded}
        back={asDirector && !embedded ? "/org/thunder?open=teams#teams" : null}
        opened={opened}
        team={{
          id: team.id,
          name: team.name,
          altName: team.altName,
          gender: team.gender,
          grades: gradesText(team.grades),
          level: team.level,
          practiceLocations: team.practiceLocations,
          createdBy: who ? team.createdBy : null,
        }}
        musts={[
          ...(!team.staff.some((x) => x.role === "HeadCoach") && !team.waitingCoach ? (["COACH INFO"] as const) : []),
          ...(team.waitingCoach ? (["COACH CELL"] as const) : []),
          ...(team.waitingCoach || team.staff.some((x) => x.role === "HeadCoach" && !x.email) ? (["COACH EMAIL"] as const) : []),
          ...(!players.length ? (["ROSTER"] as const) : []),
          ...(uniforms && players.some((p) => !number.get(p.registrantId)) ? (["PLAYER NUMBERS"] as const) : []),
        ]}
        edit={
          canEditTeam && (
            <TeamEditForm
              teamId={team.id}
              levels={team.levels}
              initial={{
                gender: team.gender,
                grades: team.grades,
                level: team.level,
                practiceLocations: team.practiceLocations.join(", "),
                altName: team.altName ?? "",
              }}
              remove={
                <DeleteTeamButton
                  teamId={team.id}
                  name={team.name}
                  players={roster?.length ?? 0}
                  practices={practices.length}
                  block={block!}
                />
              }
            />
          )
        }
        next7={
          <NextSevenDays
            games={published}
            practices={practices}
            own={own}
            scrims={scrims}
            now={new Date()}
            team={{ org: "thunder", teamId: team.id }}
            staff={staffTakes}
            mine={myKids}
            rsvps={rsvps}
          />
        }
        staff={{
          list: team.staff.map((s) => ({
            coachId: s.coachId,
            first: s.firstName,
            last: s.lastName,
            role: s.role,
            cell: s.cell,
            email: s.email,
            addedBy: who ? s.addedBy : null,
            verified: s.verified,
          })),
          waiting: team.waitingCoach && {
            ...team.waitingCoach,
            tool: asDirector && <WaitingCoachButton org="thunder" teamId={team.id} first={team.waitingCoach.first} last={team.waitingCoach.last} />,
          },
          chatKey: chatOn ? `team-${team.id}` : null,
          add: canEditStaff && <AddStaffButton teamId={team.id} canSetHead={asDirector} filledRoles={team.staff.map((s) => s.role)} grades={team.grades} />,
          addPanel: canEditStaff && (
            <AddStaffPanel
              teamId={team.id}
              gender={team.gender}
              grades={team.grades}
              canSetHead={asDirector}
              filledRoles={team.staff.map((s) => s.role)}
              users={options?.users ?? []}
              volunteers={options?.volunteers ?? []}
              parents={parentOptions}
            />
          ),
          remove: (s: TeamStaffRow) =>
            canEditStaff &&
            (asDirector || team.myRoles.includes("HeadCoach") || s.role === "Manager" || s.role === "TeamParent") &&
            (s.role !== "HeadCoach" || asDirector) && (
              <RemoveStaffButton teamId={team.id} coachId={s.coachId} role={s.role as never} label={`${s.first} ${s.last}`} />
            ),
          headEmail: (s: TeamStaffRow) => asDirector && <HeadCoachEmailButton org="thunder" teamId={team.id} name={`${s.first} ${s.last}`} />,
          edit: (s: TeamStaffRow) =>
            (who || isThunderAdmin(user)) && (
              <StaffEdit org="thunder" teamId={team.id} coachId={s.coachId} role={s.role} first={s.first} last={s.last} cell={s.cell} email={s.email} />
            ),
          viewAs: admin,
          reset: { org: "thunder", ids: [...resetList] },
          me: user.coachId,
        }}
        roster={{
          rows: players.map((p) => ({
            key: p.registrantId,
            number: number.get(p.registrantId),
            first: p.firstName,
            last: p.lastName,
            chips: <EligibleChip teamGrades={team.grades} grade={p.grade} birthdate={p.birthdate} year={schoolYear} rules={gradeRules} />,
            right: (
              <>
                {uniforms && !number.get(p.registrantId) && <span className="font-semibold text-red-600 dark:text-red-400">no number · </span>}
                {gradeLabel(p.grade)}
                {bornLabel(p.birthdate)}
                {!p.registered && <span className="text-amber-700 dark:text-amber-400"> · not registered</span>}
                {parentNeeds.has(p.registrantId) && (
                  <span className="text-zinc-500"> · 👕 parent: needs {parentNeeds.get(p.registrantId)}</span>
                )}
                {leaving.get(p.registrantId) && (
                  <span className="font-semibold text-red-600 dark:text-red-400">
                    {" "}
                    · ↩️ parent asked to leave {shortDay(leaving.get(p.registrantId)!.at)}
                    {leaving.get(p.registrantId)!.reason ? `: ${leaving.get(p.registrantId)!.reason}` : ""}
                  </span>
                )}
                {plans.get(p.registrantId) && (
                  <span className={plans.get(p.registrantId)!.late ? "font-semibold text-red-600 dark:text-red-400" : "text-zinc-500"}>
                    {" "}
                    · {plans.get(p.registrantId)!.label}
                  </span>
                )}
              </>
            ),
            more: (
              <>
                {p.parents.map((g, i) => (
                  <span key={i} className="flex flex-wrap items-baseline gap-x-2 text-xs">
                    <span className="text-zinc-600 dark:text-zinc-300">{g.name}</span>
                    {/* What this parent sees (its coaches and the organization's directors; a parent's whole login, inside it, for Admins). */}
                    {seesParents && g.slot && <ParentViewButton registrantId={p.registrantId} slot={g.slot} name={g.name} />}
                    {g.cell && <PhoneLink cell={g.cell} label={formatCell(g.cell)} />}
                    {g.email && <EmailLink email={g.email} />}
                    {!g.cell && !g.email && <span className="text-zinc-400">no cell or email</span>}
                  </span>
                ))}
                {p.registered && !p.parents.length && <span className="block text-xs text-zinc-400">No parent contact in registration</span>}
                {/* Spring players (tryout sign-ups): their family keeps the contacts in 👪 My family, so no editing here. */}
                {p.registered && !p.registrantId.startsWith("tryout-") && (
                  <PlayerParents registrantId={p.registrantId} slots={parentsOf?.get(p.registrantId) ?? []} who={who} />
                )}
                {!p.registered && <span className="block text-xs text-amber-700 dark:text-amber-400">No longer in registrations</span>}
                {refunds.some((x) => x.registrantId === p.registrantId) && (
                  <div className="mt-1">
                    <PaidList list={refunds.filter((x) => x.registrantId === p.registrantId)} canRefund title="💳 Fee payments" />
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-zinc-400">{who && `Rostered by ${p.rosteredBy}`}</span>
                  {asDirector && <RemovePlayerButton teamId={team.id} registrantId={p.registrantId} name={`${p.firstName} ${p.lastName}`} />}
                </div>
              </>
            ),
          })),
          alert: !players.length || !!issue || (!!uniforms && players.some((p) => !number.get(p.registrantId))),
          badge: issue && <Chip tone="red">{issue}</Chip>,
          cells: parentCells,
          emails: parentEmails,
          chatKey: chatOn ? `parents-${team.id}` : null,
          add: asDirector && <AddPlayersButton teamId={team.id} teamName={team.name} candidates={candidates} canSecond={hasArea(user, "players")} />,
          note: (
            <>
              {offers.length > 0 && (
                <div className="mx-4 mb-3 rounded-xl bg-amber-50 p-3 text-sm ring-1 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/30">
                  <p className="font-semibold">🏀 Offers ({offers.length})</p>
                  <p className="text-xs text-zinc-500">Not on the roster until they accept and pay. The Director makes and withdraws offers on Roster players.</p>
                  <ul className="mt-1 space-y-0.5">
                    {offers.map((o) => (
                      <li key={o.registrantId} className="flex flex-wrap justify-between gap-x-2 gap-y-1">
                        <span>
                          {o.first} <span className="font-semibold">{o.last}</span>
                        </span>
                        <span className={o.status === "accepted" ? "text-green-700 dark:text-green-400" : "text-amber-700 dark:text-amber-400"}>
                          {o.status === "accepted"
                            ? `Accepted · pay by ${shortDay(o.payBy ?? o.expiresAt)}`
                            : `Offered · until ${shortDay(o.expiresAt)}`}
                        </span>
                        {/* Fee still due: a Director of Programs records cash or check, or waives it (Earl, Dec 22). */}
                        {o.status === "accepted" && asDirector && <OfferPayButtons offerId={o.id} player={`${o.first} ${o.last}`} />}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {/* Every player needs a uniform number: set (or fixed) on this team's Uniforms card. */}
              {uniforms && players.some((p) => !number.get(p.registrantId)) && (
                <p className="mx-4 mb-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700 ring-1 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30">
                  {players.filter((p) => !number.get(p.registrantId)).length} without a uniform number: enter them in this team&apos;s Uniforms card below.
                </p>
              )}
              {onePerPlayer && (
            <p className="px-4 pb-3 text-xs text-zinc-500">
              💬 Text parents goes to one parent per player: a group text holds {MAX_GROUP_TEXT} numbers at most.
            </p>
              )}
            </>
          ),
          empty: asDirector ? "No players yet. Tap “+ Add players”." : "No players on the roster yet.",
          // Players still available (eligible, not on any team), for its coaches: ☆/★ interest and Evaluate.
          after: available && available.length > 0 && (
            <div className="border-t border-zinc-100 pt-3 dark:border-white/5">
              <div className="px-4 pb-3">
                <h3 className="font-semibold">Available players ({available.length})</h3>
                <p className="text-sm text-zinc-500 dark:text-zinc-400">
                  {team.gender} in {gradesText(team.grades)} and one grade below, not on a team yet. ★ marks your interest; only {team.name}
                  &apos;s coaches and the Director see your ratings.
                </p>
              </div>
              <AvailablePlayers teamId={team.id} teamName={team.name} cards={available} />
            </div>
          ),
        }}
        cart={cart}
        rosterDiffs={rosterDiffs}
        leagueRosters={
          copy && leagueRosterList.length
            ? {
                count: leagueRosterList.reduce((n, r) => n + r.players.filter((x) => !x.removedBy).length, 0),
                body: <MarkedLeagueRosters rosters={leagueRosterList} teamId={copy} who={who} org="thunder" id={String(team.id)} />,
              }
            : null
        }
        programs={
          copy && regs.length
            ? {
                title: "Current Registrations",
                count: regs.length,
                body: (
                  // CourtPlayers: registrations are its Directors' (Add dates, a 2nd Game); its coaches make schedule requests.
                  <LeagueRegistrations user={user} teamId={copy} programs={regs} games={games} requests={requests} canAdd={asDirector} today={easternDate(new Date())} />
                ),
              }
            : null
        }
        gamesCount={published.length + scrims.length}
        leagues={leaguesByTeam[tid]}
        games={
          <>
            {published.length + scrims.length ? (
            <ScheduleList games={published} practices={[]} scrims={scrims} today={easternDate(new Date())} />
          ) : (
            <p className="text-sm text-zinc-500">The game schedule shows here once it&apos;s published.</p>
          )}
          </>
        }
        springEvents={
          spring && {
            count: spring.selected.length,
            body: <SpringEventsCard data={spring} viewOnly={!!user.actingBy} />,
          }
        }
        uniforms={
          uniforms && {
            count: uniforms.length,
            alert: missingUniforms > 0,
            body: (
              <>
                <div className="px-4 pb-3">
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">
                    A number for every player (unique on the team), and a size for players who ordered a uniform.
                    {uniforms.some((u) => u.late) && " ✱ Uniform added after registration."}
                  </p>
                  <div className="mt-2">
                    <HowUniformsWork />
                  </div>
                </div>
                <UniformsBoard teamId={team.id} rows={who ? uniforms : uniforms.map((r) => ({ ...r, updatedBy: null }))} who={who} canUnlock={canUnlock} sizes={uniformSizes} canOrder={hasArea(user, "uniforms")} />
              </>
            ),
          }
        }
        practices={{
          count: practices.length + own.length,
          action: canBook ? <BookPracticesButton teamId={team.id} /> : undefined,
          body: (
            <>
              <div className="px-4 pb-3">
                <HowPracticesWork gyms own={canOwn} />
              </div>
              {canBook && (
                <BookPracticesPanel
                  org="thunder"
                  teamId={team.id}
                  gyms
                  own={canOwn ? { locations: ownLocations, today: easternDate(new Date()) } : null}
                  scheduleHref={null}
                />
              )}
              <TeamPractices
                org="thunder"
                teamId={team.id}
                booked={practices}
                own={own}
                canChange={canOwn}
                canCancel={canBook}
                locations={ownLocations}
                today={easternDate(new Date())}
                who={who}
                empty="No practices yet."
                addHere={!canBook}
              />
              {/* The week's whole schedule at the team's gyms (every team's practices and open times), right here. */}
              <div className="px-4 pb-4">
                <SubCard title="Full schedule" open={!!week}>
                  <PracticeContent
                    embedded
                    searchParams={Promise.resolve({ team: team.id, ...(week ? { week } : {}) })}
                    weekHref={(w) => `/org/thunder/teams/${team.id}?tab=practices&week=${w}`}
                  />
                </SubCard>
              </div>
            </>
          ),
        }}
        playbook={
          plays && {
            count: plays.length,
            action: <AddIcon id={playbookPanel(team.id)} label="Add a play" />,
            body: <PlaybookCard org={"thunder"} teamId={team.id} plays={plays} library={library ?? []} formations={formations ?? []} gender={team.gender} />,
          }
        }
      />
    </>
  );
}
