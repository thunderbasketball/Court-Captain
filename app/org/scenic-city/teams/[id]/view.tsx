import type { TeamOnly } from "@/lib/team-parts";
import PaidNotice from "../../../../PaidNotice";
import { mayNotAddDates } from "@/lib/league-dates";
import { Suspense } from "react";
import { wrongBirthdate } from "@/lib/roster-match";
import { teamCart } from "../../../../cart/teamCart";
import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { currentUser, devBypass } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { resetIds } from "@/lib/login-reset";
import { teamLeagues } from "@/lib/league-rules";
import { seesWho } from "@/lib/org-admin";
import { scheduledGames } from "@/lib/scenic-games";
import { leagueTeamPage } from "@/lib/scenic-team-page";
import { leagueRosters } from "@/lib/roster-snapshot";
import { teamRosterDiffs } from "@/lib/roster-variance";
import { TeamRosterWarning } from "../../../../RosterDiffs";
import { ImportPlayersButton, PlayerBirthdate, PlayerInfo } from "../../../[slug]/teams/RosterTools";
import { MissingNumbers, PlayerNumber } from "../../../../roster-numbers/RosterNumbers";
import MarkedLeagueRosters from "../../../../league-roster/MarkedLeagueRosters";
import { teamRequests } from "@/lib/schedule-requests";
import { easternDate } from "@/lib/time";
import { ScheduleList } from "../../../../LeagueGames";
import NextSevenDays from "../../../../NextSevenDays";
import LeagueRegistrations from "../../../../LeagueRegistrations";
import TeamPage, { type TeamStaffRow } from "../../../../TeamPage";
import { MustBeEntered } from "../../../../TeamRow";
import SubCard from "../../../../SubCard";
import { leagueTeamRef, teamLogo } from "@/lib/team-logos";
import { keptRoster, leagueRoster, mayManageLeagueTeam } from "@/lib/league-roster";
import { leagueStaff } from "@/lib/scenic-team-page";
import { AddLeaguePlayer, AddLeagueStaff, EditLeagueStaff, RemoveLeaguePlayer } from "./LeagueTeamTools";
import { isOrgAdmin as isAdminOf, orgHasArea as hasAreaIn } from "@/lib/org-admin";


// A League team's page (Solo teams and outside clubs' teams), like every organization's team page: its card (with
// `edit`: Edit and Delete, from the Teams list), Current Registrations (dates, Brackets, Paid, its games) with Schedule
// requests, Next 10 days, Staff, Games. On its own page, or opened inside its row on the Teams list (`embedded`). Who may
// see it is checked in lib/scenic-team-page.
export async function LeagueTeamView({ id, opened = "", embedded = false, edit, only }: { id: string; opened?: string; embedded?: boolean; edit?: ReactNode; only?: TeamOnly }) {
  const user = await currentUser();
  if (!user) redirect(devBypass ? "/dev-login" : "/login");
  const page = await leagueTeamPage(db, user, id);
  if (!page) {
    if (embedded) return null;
    notFound();
  }
  const deps = { pool: db, now: () => new Date() };
  const leagueRosterList = await leagueRosters(deps, user, id); // locked at its 1st game in a League
  // Where the roster differs from its League roster (warned on the Roster card).
  const rosterDiffs = leagueRosterList.length ? await teamRosterDiffs(db, user, id, new Date()) : [];
  const remover = await mayManageLeagueTeam(db, user, id, true); // removing players: not the Team Manager
  const [who, games, requests, players, manage, kept, staffBy, mayAdd] = await Promise.all([
    seesWho(db, user, "scenic-city"),
    scheduledGames(db, [id]).then((g) => g[id] ?? []),
    teamRequests(deps, user, id), // its coaches (and the Scheduler) only
    leagueRoster(db, id),
    mayManageLeagueTeam(db, user, id), // its coaches and Team Manager, Scenic City's Directors of Teams: roster and staff
    db.query("select 1 from scenic_teams where id = $1 and org_team_id is null and thunder_team_id is null", [id]).then((r) => !!r.rowCount),
    leagueStaff(db, [id]), // its whole staff, from where it's kept (Thunder's, its organization's, or here)
    mayNotAddDates(db, user, id).then((no) => no === null), // its Team Manager too (Add dates, a 2nd Game)
  ]);
  // A team kept elsewhere (an organization's or Thunder's): its roster there, read only (changed on its own team page).
  const elsewhere = kept ? [] : await keptRoster(db, id);
  // Scenic City's own staff (Owners, Admins, Directors of Teams): they also correct or remove the Head Coach.
  const leagueStaffer = manage && ((await hasAreaIn(db, user.coachId, "scenic-city", "teams")) || (await isAdminOf(db, user.coachId, "scenic-city")));
  const today = easternDate(new Date());
  const wrong = (p: { birthdate: string | null; grade: number | null }) => wrongBirthdate(p, today); // a birthdate that can't be right
  const published = games.filter((g) => g.published);
  const t = page.team;
  const schedule = requests && requests.length ? requests : null;
  // Its logo: kept with the team it comes from (Thunder's or its organization's), or here for a Solo team.
  const ref = await leagueTeamRef(db, id);
  const logo = ref && { ...ref, ...(await teamLogo(db, user, ref.kind, ref.id)) };

  return (
    <>
      {/* Back from paying: what was booked. */}
      {!embedded && (
        <Suspense fallback={null}>
          <PaidNotice />
        </Suspense>
      )}
      <TeamPage
        only={only}
        org="scenic-city"
        logo={logo ? { url: logo.logo, kind: logo.kind, id: logo.id, canSet: logo.canSet } : undefined}
        embedded={embedded}
        back={page.manage && !embedded ? "/org/scenic-city/teams" : null}
        edit={edit}
        team={{ id: t.id, name: t.name, altName: t.altName, gender: t.gender, grades: t.grades, level: t.level, practiceLocations: [], createdBy: who ? t.createdBy : null }}
        musts={[
          ...(page.head ? [] : ["COACH INFO" as const]),
          ...(kept && !players.length ? ["ROSTER" as const] : []),
          ...(kept && players.some((p) => !p.birthdate) ? ["PLAYER BIRTHDATES" as const] : []),
          ...(kept && players.some(wrong) ? ["WRONG BIRTHDATES" as const] : []),
          ...(kept && players.some((p) => !p.jersey) ? ["PLAYER NUMBERS" as const] : []),
        ]}
        next7={<NextSevenDays games={published} practices={[]} own={[]} now={new Date()} team={{ org: "scenic-city", teamId: t.id }} staff={false} mine={[]} rsvps={{}} />}
        opened={opened}
        staff={{
          list: (staffBy[id] ?? []).map((m, i) => ({
            coachId: m.coachId ?? `staff-${i}`, // other staff kept here have no login
            first: m.first,
            last: m.last,
            role: m.role,
            cell: m.cell,
            email: m.email,
            addedBy: null,
            verified: m.verified,
          })),
          waiting: null,
          chatKey: null,
          // Its other staff (Assistant Coach, Manager, Team Parent): its coach or a Director of Programs adds and removes them.
          addPanel: manage && kept ? <AddLeagueStaff teamId={t.id} /> : undefined,
          // Edit (a wrong name, cell or email) and Remove: its coach or a Director of Programs; the Head Coach, Scenic City's staff.
          remove: (s: TeamStaffRow) =>
            manage && kept && (s.role !== "HeadCoach" || leagueStaffer) ? (
              <EditLeagueStaff teamId={t.id} role={s.role} first={s.first} last={s.last} cell={s.cell ?? null} email={s.email ?? null} canRemove />
            ) : null,
          headEmail: () => null,
          viewAs: who && !user.actingBy, // Owners and Admins: 👁 View As each staff member with a login
          reset: { org: "scenic-city", ids: [...(await resetIds(db, user, "scenic-city", (staffBy[id] ?? []).map((m) => m.coachId)))] },
          me: user.coachId,
        }}
        roster={{
          rows: !kept
            ? elsewhere.map((p) => ({
                key: p.key,
                number: p.jersey,
                first: p.first,
                last: p.last,
                right: <span className="text-xs text-zinc-500">{p.grade === null ? "" : p.grade === 0 ? "K" : `Grade ${p.grade}`}</span>,
                more: null,
              }))
            : players.map((p) => ({
            key: p.id,
            number: p.jersey,
            first: p.first,
            last: p.last,
            right: (
              <span className="text-xs text-zinc-500">
                {!p.jersey && <span className="font-medium text-red-600 dark:text-red-400">no number · </span>}
                {p.grade !== null && `${p.grade === 0 ? "K" : `Grade ${p.grade}`} · `}
                {p.birthdate ? `Born ${Number(p.birthdate.slice(5, 7))}/${Number(p.birthdate.slice(8, 10))}/${p.birthdate.slice(0, 4)}` : <span className="font-medium text-red-600 dark:text-red-400">no birthdate</span>}
                {wrong(p) && <span className="font-medium text-red-600 dark:text-red-400"> · check birthdate</span>}
              </span>
            ),
            more: (
              <div className="space-y-1 text-sm text-zinc-600 dark:text-zinc-300">
                {manage && kept && <PlayerInfo key={`${p.first} ${p.last} ${p.grade}`} org={null} teamId={t.id} player={p} />}
                <PlayerBirthdate org={null} teamId={t.id} playerId={p.id} birthdate={p.birthdate} grade={p.grade} canEdit={manage && kept} />
                {who && <p className="text-xs text-zinc-500">Added by {p.addedBy}</p>}
                {manage && kept && <PlayerNumber key={p.jersey ?? ""} org={null} teamId={t.id} id={p.id} number={p.jersey} />}
                {remover && <RemoveLeaguePlayer id={p.id} name={`${p.first} ${p.last}`} />}
              </div>
            ),
          })),
          alert: kept && (!players.length || players.some((p) => !p.birthdate || !p.jersey || wrong(p))),
          cells: [],
          emails: [],
          chatKey: null,
          add: manage && kept ? <ImportPlayersButton org={null} teamId={t.id} /> : undefined,
          note: (
            <>
              {!kept && elsewhere.length > 0 && <p className="px-4 pb-2 text-xs text-zinc-500">{t.from}&apos;s roster, kept on its own team page (changes are made there).</p>}
              {kept && (
                <MissingNumbers
                  org={null}
                  teamId={t.id}
                  players={players.filter((p) => !p.jersey)}
                  taken={players.flatMap((p) => (p.jersey ? [p.jersey] : []))}
                  canEdit={manage}
                />
              )}
              {manage && <AddLeaguePlayer teamId={t.id} />}
            </>
          ),
          empty: kept ? "No players yet." : `${t.from}: its roster is kept on its own team page.`,
        }}
        cart={embedded ? null : await teamCart(user, "scenic-city")}
        rosterDiffs={rosterDiffs}
        leagueRosters={
          leagueRosterList.length
            ? {
                count: leagueRosterList.reduce((n, r) => n + r.players.filter((x) => !x.removedBy).length, 0),
                body: <MarkedLeagueRosters rosters={leagueRosterList} teamId={id} who={who} org="scenic-city" id={id} />,
              }
            : null
        }
        gamesCount={published.length}
        leagues={(await teamLeagues(db, "league", [String(t.id)], new Date()))[String(t.id)]}
        games={
          published.length ? (
            <ScheduleList games={published} practices={[]} scrims={[]} today={today} />
          ) : (
            <p className="text-sm text-zinc-500">The game schedule shows here once it&apos;s published.</p>
          )
        }
        programs={
          page.programs.length
            ? {
                title: "Current Registrations",
                count: page.programs.length,
                body: (
                  <LeagueRegistrations user={user} teamId={t.id} programs={page.programs} games={games} requests={schedule} canAdd={!!requests || mayAdd} today={today} />
                ),
              }
            : null
        }
      />
    </>
  );
}

// The new site's Coach view (Earl, Dec 21: its team cards already show the schedule, roster and staff): only what the
// League team page adds, for whoever may open that page (leagueTeamPage: its coaches, staff, club contacts, the League's
// team managers); null for anyone else. Each part is null when it has nothing.
export type LeagueTeamParts = {
  musts: ReactNode | null; // MUST BE ENTERED: coach info, roster, birthdates, numbers
  registrations: { title: string; count: number; node: ReactNode } | null; // dates, a 2nd game, invoices, requests, sit-outs
  leagueRosters: { count: number; node: ReactNode } | null; // the rosters locked at its 1st game in each League
  rosterChanges: ReactNode | null; // its roster's changes since then, waiting for the League's approval (Earl, Dec 21)
};
export async function leagueTeamParts(id: string): Promise<LeagueTeamParts | null> {
  const user = await currentUser();
  if (!user) return null;
  const page = await leagueTeamPage(db, user, id);
  if (!page) return null;
  const deps = { pool: db, now: () => new Date() };
  const [who, games, requests, players, kept, mayAdd, leagueRosterList] = await Promise.all([
    seesWho(db, user, "scenic-city"),
    scheduledGames(db, [id]).then((g) => g[id] ?? []),
    teamRequests(deps, user, id),
    leagueRoster(db, id),
    db.query("select 1 from scenic_teams where id = $1 and org_team_id is null and thunder_team_id is null", [id]).then((r) => !!r.rowCount),
    mayNotAddDates(db, user, id).then((no) => no === null),
    leagueRosters(deps, user, id),
  ]);
  const rosterDiffs = leagueRosterList.length ? await teamRosterDiffs(db, user, id, new Date()) : [];
  const today = easternDate(new Date());
  const wrong = (p: { birthdate: string | null; grade: number | null }) => wrongBirthdate(p, today);
  const musts = [
    ...(page.head ? [] : ["COACH INFO" as const]),
    ...(kept && !players.length ? ["ROSTER" as const] : []),
    ...(kept && players.some((p) => !p.birthdate) ? ["PLAYER BIRTHDATES" as const] : []),
    ...(kept && players.some(wrong) ? ["WRONG BIRTHDATES" as const] : []),
    ...(kept && players.some((p) => !p.jersey) ? ["PLAYER NUMBERS" as const] : []),
  ];
  const schedule = requests && requests.length ? requests : null;
  return {
    musts: musts.length ? (
      <div className="space-y-1">
        {musts.map((m) => (
          <MustBeEntered key={m} what={m} />
        ))}
      </div>
    ) : null,
    registrations: page.programs.length
      ? {
          title: "Current Registrations",
          count: page.programs.length,
          node: (
            <LeagueRegistrations
              user={user}
              teamId={page.team.id}
              programs={page.programs}
              games={games}
              requests={schedule}
              canAdd={!!requests || mayAdd}
              today={today}
              after={
                // 🔒 League roster beside Schedule requests (Earl, Dec 21).
                leagueRosterList.length ? (
                  <SubCard title="🔒 League roster" count={leagueRosterList.reduce((n, r) => n + r.players.filter((x) => !x.removedBy).length, 0)}>
                    <MarkedLeagueRosters rosters={leagueRosterList} teamId={id} who={who} org="scenic-city" id={id} />
                  </SubCard>
                ) : null
              }
            />
          ),
        }
      : null,
    leagueRosters: leagueRosterList.length
      ? {
          count: leagueRosterList.reduce((n, r) => n + r.players.filter((x) => !x.removedBy).length, 0),
          node: <MarkedLeagueRosters rosters={leagueRosterList} teamId={id} who={who} org="scenic-city" id={id} />,
        }
      : null,
    rosterChanges: rosterDiffs.length ? <TeamRosterWarning diffs={rosterDiffs} /> : null,
  };
}
