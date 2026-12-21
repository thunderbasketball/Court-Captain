"use server";

import { teamFollowers, type FollowerCount } from "@/lib/team-followers";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth/server";
import { isOrgAdmin, orgHasArea } from "@/lib/org-admin";
import { isOrgSlug } from "@/lib/orgs";
import { upcomingForTeam } from "@/lib/practice/schedule";
import { ownPracticesOn, upcomingOwnPractices } from "@/lib/team-practices";
import { mayPreview } from "./access";
import { publicLeague } from "@/lib/public-league";
import { publicly } from "@/lib/public-cache";
import { leagueRosterNames, matches, searchWords } from "@/lib/league-search";
import { easternDate } from "@/lib/time";
import { leagueStaff, type LeagueStaffMember } from "@/lib/scenic-team-page";
import { myLeagueTeamsByRole } from "@/lib/my-league-teams";
import { forViewer, orgPeople, pick, platformStaff, teamPeople, type Who } from "@/lib/visible-users";
import { keptRoster, leagueRoster } from "@/lib/league-roster";
import { ranked, teamCards, type FinderTeam } from "./parts";

export type SearchResult = { teams: FinderTeam[]; players: Record<string, string[]>; more: boolean };
const MAX = 10;

// Preview A's search: teams by name or grade, players by public name ("Ava L."). Preview only for now: the same people
// as the preview page (Scenic City's Owners and Admins, CourtCaptain staff), checked here.
export async function searchLeagueAction(org: unknown, programId: unknown, text: unknown): Promise<SearchResult | null> {
  if (org !== "scenic-city" || typeof programId !== "string" || !/^\d{1,18}$/.test(programId)) return null;
  const words = searchWords(text);
  if (!words) return { teams: [], players: {}, more: false };
  const user = await currentUser();
  // Logged out: the public preview (public names only); logged in: the preview's own people.
  if (user && !(await mayPreview(user, org))) return null;
  const now = new Date();
  const today = easternDate(now);
  const league = await publicly(`league:${today}:${programId}`, () => publicLeague(db, now, programId));
  if (!league) return null;
  const names = await publicly(`league-names:${today}:${programId}`, () => leagueRosterNames(db, programId));
  const cards = teamCards(league);
  const players: Record<string, string[]> = {};
  for (const p of names) if (matches(p.name, words)) (players[p.team] ??= []).push(`${p.name}${p.jersey ? ` #${p.jersey}` : ""}`);
  // Teams whose name or grade matches first, then teams with a matching player.
  const byName = cards.filter((t) => matches(`${t.name} ${t.group}`, words));
  const byPlayer = cards.filter((t) => players[t.id] && !byName.includes(t));
  const all = [...byName, ...byPlayer];
  const teams = all.slice(0, MAX);
  return { teams, players: Object.fromEntries(teams.filter((t) => players[t.id]).map((t) => [t.id, players[t.id].slice(0, 3)])), more: all.length > MAX };
}

// coachId: their login, when they have one and the viewer may View as them (Thunder's Owners and Admins).
export type Parent = { name: string; cell: string | null; email: string | null; coachId?: string };
export type PlayerInfo = { full: string; grade: number | null; birthdate: string | null; parents?: Parent[] };

export type TeamInfo = {
  team: FinderTeam;
  level: string;
  // null: no roster in the app. `info` (Owners, Admins and the team's coaches only, checked here): the player's full name,
  // grade and birthdate (birthdate only for a team whose roster is kept in the League).
  // `parents` (a Thunder team's players, from registration): only for the team's coaches and Thunder's Owners and Admins.
  roster: { name: string; jersey: string | null; info?: PlayerInfo }[] | null;
  standings: { id: string; name: string; w: number; l: number; pi: number }[]; // its grade, in order
  // Its staff, for everyone (Earl, Dec 8): role and name. `contacts` (cell and email sent): Scenic City's Owners and Admins,
  // the team's coaches and its players' parents, checked here; anyone else gets no cell, email or login id. View as:
  // Owners and Admins (not while viewing as someone).
  staff: { list: LeagueStaffMember[]; viewAs: boolean; contacts: boolean };
  // 👁 Visible to (for development): who sees this team's private parts, by name.
  seenBy: Who[];
  followers: FollowerCount; // its follower number (lib/team-followers.ts): devices of its staff, families and followers
  // Its coming practices (Earl, Dec 9: an organization with CourtPractice), soonest first: booked slots (Thunder) and its
  // own-gym practices. Only for the team's coaches and parents and its organization's Owners, Admins and Directors of
  // Rosters or Development; null for anyone else or an organization without practices.
  practices: { at: string; minutes: number; where: string }[] | null;
};

// A League team's coming practices, from its own organization (checked here): see TeamInfo.practices.
async function teamPractices(
  teamId: string,
  coachId: string | null,
  mine: boolean,
  now: Date,
): Promise<TeamInfo["practices"]> {
  if (!coachId) return null;
  const r = await db.query<{ thunder: string | null; orgTeam: string | null; org: string | null }>(
    `select t.thunder_team_id::text as thunder, t.org_team_id::text as "orgTeam", ot.org
       from scenic_teams t left join org_teams ot on ot.id = t.org_team_id
      where t.id = $1`,
    [teamId],
  );
  const x = r.rows[0];
  const ref = x?.thunder ? { org: "thunder", teamId: x.thunder } : x?.orgTeam && x.org ? { org: x.org, teamId: x.orgTeam } : null;
  if (!ref || !isOrgSlug(ref.org) || !(await ownPracticesOn(db, ref.org))) return null;
  if (!mine && !(await orgHasArea(db, coachId, ref.org, "teams", "practices"))) return null;
  const deps = { pool: db, now: () => now };
  const [booked, own] = await Promise.all([
    x?.thunder ? upcomingForTeam(deps, x.thunder, 12) : [],
    upcomingOwnPractices(deps, ref, 12),
  ]);
  return [
    ...booked.map((p) => ({ at: new Date(p.startsAt).toISOString(), minutes: 60, where: `${p.gym} · ${p.court}` })),
    ...own.map((p) => ({ at: new Date(p.startsAt).toISOString(), minutes: p.minutes, where: p.location })),
  ]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, 12);
}

// A team's page in the preview (tap any team name): its record and place, games, public roster and its grade's standings.
export async function teamInfoAction(org: unknown, programId: unknown, teamId: unknown): Promise<TeamInfo | null> {
  if (org !== "scenic-city" || typeof programId !== "string" || !/^\d{1,18}$/.test(programId) || typeof teamId !== "string" || !/^\d{1,18}$/.test(teamId))
    return null;
  const user = await currentUser();
  // Logged out (Earl, Dec 9): the public team view (record, games, public roster, staff names; no contacts, player
  // info or Visible to). Logged in: the preview's own people only.
  if (user && !(await mayPreview(user, org))) return null;
  const orgAdmin = !!user && !user.actingBy && (await isOrgAdmin(db, user.coachId, org)); // Staff: not while viewing as someone
  // A coach of this team sees its staff too (as on their team page), also when an Admin views the app as them.
  const now = new Date();
  const mineByRole = user ? await myLeagueTeamsByRole(db, user.coachId, org, now, true) : { coach: [], parent: [] };
  const coaches = mineByRole.coach.includes(teamId);
  const contacts = orgAdmin || coaches || mineByRole.parent.includes(teamId);
  const today = easternDate(now);
  const league = await publicly(`league:${today}:${programId}`, () => publicLeague(db, now, programId));
  if (!league) return null;
  const team = teamCards(league).find((t) => t.id === teamId);
  const group = league.groups.find((g) => g.teams.some((t) => t.id === teamId));
  if (!team || !group) return null;
  const names = await publicly(`league-names:${today}:${programId}`, () => leagueRosterNames(db, programId));
  // Owners, Admins and the team's coaches: each player's info, matched to the public roster by public name and number.
  const details = new Map<string, PlayerInfo>();
  if (orgAdmin || coaches) {
    const kept = await leagueRoster(db, teamId);
    const rows: { key?: string; first: string; last: string; jersey: string | null; grade: number | null; birthdate: string | null }[] = kept.length
      ? kept
      : (await keptRoster(db, teamId)).map((p) => ({ ...p, birthdate: null }));
    // Parents: Thunder's players only (their registration), for the team's coaches and Thunder's Owners and Admins (a
    // League Admin of another organization doesn't see a club's families). Not while viewing as someone who isn't one.
    const thunder = rows.flatMap((p) => (p.key?.startsWith("t") ? [p.key.slice(1)] : []));
    const parents = new Map<string, Parent[]>();
    const thunderAdmin = !!user && !user.actingBy && (await isOrgAdmin(db, user.coachId, "thunder"));
    if (thunder.length && (coaches || thunderAdmin)) {
      const r = await db.query<{
        id: string;
        f1: string | null;
        l1: string | null;
        c1: string | null;
        e1: string | null;
        f2: string | null;
        l2: string | null;
        c2: string | null;
        e2: string | null;
      }>(
        `select registrant_id::text as id, parent1_first as f1, parent1_last as l1, parent1_cell as c1, parent1_email as e1,
                parent2_first as f2, parent2_last as l2, parent2_cell as c2, parent2_email as e2
           from registrations where registrant_id::text = any($1::text[])`,
        [thunder],
      );
      for (const x of r.rows) {
        const list = [
          [x.f1, x.l1, x.c1, x.e1],
          [x.f2, x.l2, x.c2, x.e2],
        ]
          .map(([f, l, c, e]) => ({
            name: `${(f ?? "").trim()} ${(l ?? "").trim()}`.trim(),
            cell: c && /^\d{10}$/.test(c) ? c : null,
            email: e?.trim() || null,
          }))
          .filter((p) => p.name || p.cell || p.email);
        if (list.length) parents.set(x.id, list);
      }
      // 👁 View as a parent with a login (by their cell): Thunder's Owners and Admins only (actAs checks again).
      const cells = [...parents.values()].flat().flatMap((p) => (p.cell ? [p.cell] : []));
      if (thunderAdmin && cells.length) {
        const u = await db.query<{ cell: string; id: string }>("select cell, coach_id as id from users where active and cell = any($1::text[])", [cells]);
        const byCell = new Map(u.rows.map((x) => [x.cell, x.id]));
        for (const list of parents.values()) for (const p of list) if (p.cell && byCell.has(p.cell)) p.coachId = byCell.get(p.cell);
      }
    }
    for (const p of rows)
      details.set(`${p.first.trim()} ${p.last.trim().charAt(0).toUpperCase()}.|${p.jersey ?? ""}`, {
        full: `${p.first.trim()} ${p.last.trim()}`,
        grade: p.grade,
        birthdate: p.birthdate,
        parents: p.key?.startsWith("t") ? parents.get(p.key.slice(1)) : undefined,
      });
  }
  const roster = names.filter((p) => p.team === teamId).map((p) => ({ name: p.name, jersey: p.jersey, info: details.get(`${p.name}|${p.jersey ?? ""}`) }));
  roster.sort((a, b) => (Number(a.jersey ?? 999) || 999) - (Number(b.jersey ?? 999) || 999) || a.name.localeCompare(b.name));
  return {
    team,
    level: group.level,
    roster: roster.length ? roster : null,
    standings: ranked(group.teams).map((t) => ({ id: t.id, name: t.name, w: t.w, l: t.l, pi: t.pi })),
    staff: {
      list: ((await leagueStaff(db, [teamId]))[teamId] ?? []).map((s) =>
        contacts ? s : { ...s, cell: "", email: null, coachId: orgAdmin ? s.coachId : null },
      ),
      viewAs: orgAdmin,
      contacts,
    },
    seenBy: user ? forViewer(await teamSeenBy(org, teamId), user.coachId, !!user.actingBy) : [],
    followers: await teamFollowers(db, [teamId], new Date()),
    practices: await teamPractices(teamId, user?.coachId ?? null, coaches || mineByRole.parent.includes(teamId), now),
  };
}

// 👁 Visible to on a team view (for development): the actual people who see its contacts, player info and parents.
async function teamSeenBy(org: string, teamId: string): Promise<Who[]> {
  // One after another: few connections at once (Supabase's pooler times out logins when too many open together).
  const tp = await teamPeople(db, teamId);
  const league = await orgPeople(db, org);
  const staff = await platformStaff(db);
  const who: Who[] = [
    { label: "The team's coaches: staff contacts, player info, parents", names: tp.coaches },
    { label: "The team's parents: staff contacts", names: tp.parents },
    { label: "League Owners and Admins: staff contacts, View as, player info", names: pick(league, (p) => p.owner || p.admin) },
    { label: "CourtCaptain staff: the same as League Admins", names: staff },
  ];
  if (tp.thunder)
    who.push({ label: "Thunder Owners and Admins: parents' contacts and View as", names: pick(await orgPeople(db, "thunder"), (p) => p.owner || p.admin) });
  return who;
}
