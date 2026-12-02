import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { adminCanSee, type SessionUser } from "./auth/service";
import {
  addLeaguePlayer,
  editLeagueStaff,
  removeLeagueHeadCoach,
  importLeagueRows,
  leagueRoster,
  mayManageLeagueTeam,
  previewLeagueImport,
  previewLeagueRows,
  removeLeaguePlayer,
  removeLeagueStaff,
  saveLeagueStaff,
  setLeagueBirthdate,
} from "./league-roster";
import { leagueStaff, leagueTeamPage, myLeagueTeams } from "./scenic-team-page";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const dee = person("9913694", "Dee"); // Scenic City Director of Programs
const mo = person("5550101", "Mo"); // the team's Head Coach (a FastBreak team)
const sam = person("5550002", "Sam"); // nobody here

describe("a League team's roster and staff", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const deps = () => ({ pool: db.pool, now: () => new Date("2026-11-23T15:00:00Z") });
  let team = "";
  let orgCopy = "";

  beforeEach(async () => {
    await db.reset();
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values
         ('9913694', 'Dee', 'X', '4239913694'), ('5550101', 'Mo', 'Gray', '4235550101'), ('5550002', 'Sam', 'X', '4235550002')`,
    );
    await grant(db.pool, "9913694 scenic-city Director");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('9913694', 'scenic-city', 'teams', 'test')");
    await db.pool.query(
      "insert into partners (name, kind, hosts_games, registers_teams, approved, created_by, abbr) values ('FastBreak', 'Organization', false, true, true, 't', 'FB')",
    );
    team = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_teams (name, gender, grade_low, grade, level, partner_id, coach_id, fastbreak_id, created_by, updated_by)
         select '5B Magic Gray', 'Boys', 5, 5, 'COMP', id, '5550101', 10, 't', 't' from partners where name = 'FastBreak' returning id::text`,
      )
    ).rows[0].id;
    // An organization's team's League copy: its roster is kept there, not here.
    await db.pool.query("insert into organizations (slug, name, short_name, kind) values ('chatt', 'City of Chattanooga', 'Chatt', 'Organization') on conflict do nothing");
    const ot = (
      await db.pool.query<{ id: string }>(
        "insert into org_teams (org, name, gender, grade_low, grade, level, created_by) values ('chatt', '5B Chatt Lee', 'Boys', 5, 5, 'COMP', 'x') returning id::text",
      )
    ).rows[0].id;
    orgCopy = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_teams (name, gender, grade_low, grade, level, partner_id, org_team_id, created_by, updated_by)
         select '5B Chatt Lee', 'Boys', 5, 5, 'COMP', id, $1, 't', 't' from partners where name = 'FastBreak' returning id::text`,
        [ot],
      )
    ).rows[0].id;
  });

  it("its coach and the Directors of Programs add and remove players (by jersey number) and staff; nobody else", async () => {
    expect(await mayManageLeagueTeam(db.pool, mo, team)).toBe(true);
    expect(await mayManageLeagueTeam(db.pool, dee, team)).toBe(true);
    expect(await mayManageLeagueTeam(db.pool, sam, team)).toBe(false);
    expect(await mayManageLeagueTeam(db.pool, dee, orgCopy)).toBe(false); // kept on its organization's team page

    expect(await addLeaguePlayer(deps(), sam, team, { first: "Ava", last: "Lee" })).toMatchObject({ ok: false });
    expect(await addLeaguePlayer(deps(), mo, team, { first: "=cmd|x", last: "Lee" })).toMatchObject({ ok: false });
    expect(await addLeaguePlayer(deps(), mo, team, { first: "Ava", last: "Lee", birthdate: "2/30/2015" })).toMatchObject({ ok: false });
    expect(await addLeaguePlayer(deps(), mo, team, { first: "Ava", last: "Lee", grade: "5", jersey: "12", birthdate: "5/3/2015" })).toMatchObject({ ok: true });
    const ben = (await addLeaguePlayer(deps(), dee, team, { first: "Ben", last: "Cole", jersey: "3" })) as { id: string };
    await addLeaguePlayer(deps(), mo, team, { first: "Cal", last: "Day" });
    const roster = await leagueRoster(db.pool, team);
    expect(roster.map((p) => [p.first, p.jersey, p.birthdate, p.addedBy])).toEqual([
      ["Ben", "3", null, "Dee X"],
      ["Ava", "12", "2015-05-03", "Mo X"],
      ["Cal", null, null, "Mo X"],
    ]);
    expect(await removeLeaguePlayer(deps(), sam, ben.id)).toMatchObject({ ok: false });
    expect(await removeLeaguePlayer(deps(), mo, ben.id)).toEqual({ ok: true });
    expect((await leagueRoster(db.pool, team)).length).toBe(2);

    // Staff: one per role; adding again replaces; only its coach or a Director of Programs.
    expect(await saveLeagueStaff(deps(), sam, team, { role: "AsstCoach", first: "Al", last: "Ash", cell: "4235550303" })).toMatchObject({ ok: false });
    expect(await saveLeagueStaff(deps(), mo, team, { role: "Boss", first: "Al", last: "Ash", cell: "4235550303" })).toMatchObject({ ok: false });
    expect(await saveLeagueStaff(deps(), mo, team, { role: "AsstCoach", first: "Al", last: "Ash", cell: "423" })).toMatchObject({ ok: false });
    expect(await saveLeagueStaff(deps(), mo, team, { role: "AsstCoach", first: "Al", last: "Ash", cell: "(423) 555-0303" })).toEqual({ ok: true });
    expect(await saveLeagueStaff(deps(), mo, team, { role: "AsstCoach", first: "Bo", last: "Bell", cell: "4235550404", email: "bo@example.com" })).toEqual({ ok: true });
    const staff = await db.pool.query("select role, first_name, cell, email, added_by from scenic_team_staff where team_id = $1", [team]);
    expect(staff.rows).toEqual([{ role: "AsstCoach", first_name: "Bo", cell: "4235550404", email: "bo@example.com", added_by: "Mo X" }]);
    expect(await removeLeagueStaff(deps(), sam, team, "AsstCoach")).toMatchObject({ ok: false });
    expect(await removeLeagueStaff(deps(), dee, team, "AsstCoach")).toEqual({ ok: true });
    expect((await db.pool.query("select count(*)::int as n from scenic_team_staff")).rows[0].n).toBe(0);
  }, 120_000);

  it("imports its roster like an organization's, birthdates can be fixed, and its Assistant Coach logs in and manages the team", async () => {
    const text = "Zoe Hart II     3/20/2017    4   24\nEli Park    9/1/2017   4   5\nAva Lee   1/1/2016   4   12";
    const layout = { columns: ["name", "birthdate", "grade", "jersey"], header: false };
    await addLeaguePlayer(deps(), mo, team, { first: "Ava", last: "Lee", jersey: "7" });
    expect(await previewLeagueImport(deps(), sam, team, text, layout)).toMatchObject({ ok: false });
    expect(await previewLeagueImport(deps(), dee, orgCopy, text, layout)).toMatchObject({ ok: false }); // kept on its organization's page
    const pre = await previewLeagueImport(deps(), mo, team, text, layout);
    if (!pre.ok) throw new Error(pre.message);
    expect(pre.rows.map((r) => [r.first, r.last, r.status])).toEqual([
      ["Zoe", "Hart II", "new"],
      ["Eli", "Park", "new"],
      ["Ava", "Lee", "exists"],
    ]);
    const bad = [{ ...pre.rows[0], grade: "" }];
    expect(await previewLeagueRows(deps(), mo, team, bad)).toMatchObject({ ok: true, rows: [{ status: "error" }] });
    expect(await importLeagueRows(deps(), sam, team, pre.rows)).toMatchObject({ ok: false });
    expect(await importLeagueRows(deps(), mo, team, [...pre.rows, { ...pre.rows[0], first: "Kit", jersey: "5" }, { ...pre.rows[0], first: "=x" }])).toMatchObject({
      ok: true,
      added: ["Zoe Hart II", "Eli Park"],
      skipped: ["Ava Lee: already on the team", "Kit Hart II: #5 is taken", expect.stringContaining("First and last name")],
    });
    const eli = (await leagueRoster(db.pool, team)).find((p) => p.first === "Eli")!;
    expect(await setLeagueBirthdate(deps(), sam, team, eli.id, "5/3/2016")).toMatchObject({ ok: false });
    expect(await setLeagueBirthdate(deps(), mo, team, eli.id, "nope")).toMatchObject({ ok: false });
    expect(await setLeagueBirthdate(deps(), mo, team, eli.id, "5/3/2016")).toEqual({ ok: true });
    expect((await leagueRoster(db.pool, team)).find((p) => p.first === "Eli")!.birthdate).toBe("2016-05-03");

    // The coach adds an Assistant Coach: a login with that cell, the Coach role, this team; a Manager a login too (no
    // Coach role) that sees the team, but can't change it.
    const coachRole = async (cell: string) =>
      (await db.pool.query("select 1 from org_roles r join users u on u.coach_id = r.coach_id where u.cell = $1 and r.org = 'scenic-city' and r.role = 'Coach'", [cell])).rowCount;
    expect(await saveLeagueStaff(deps(), mo, team, { role: "AsstCoach", first: "Al", last: "Ash", cell: "4235550303", email: "al@example.com" })).toEqual({ ok: true });
    expect(await saveLeagueStaff(deps(), mo, team, { role: "Manager", first: "Meg", last: "May", cell: "4235550505" })).toEqual({ ok: true });
    const al = person("5550303", "Al");
    expect(await coachRole("4235550303")).toBe(1);
    expect(await coachRole("4235550505")).toBe(0);
    expect(await mayManageLeagueTeam(db.pool, al, team)).toBe(true);
    expect((await myLeagueTeams(db.pool, "5550303")).map((t) => t.id)).toEqual([team]);
    expect(await leagueTeamPage(db.pool, al, team)).not.toBeNull();
    expect((await leagueStaff(db.pool, [team]))[team].map((m) => [m.role, m.first, m.coachId])).toEqual([
      ["HeadCoach", "Mo", "5550101"],
      ["AsstCoach", "Al", "5550303"],
      ["Manager", "Meg", "5550505"],
    ]);
    const meg = person("5550505", "Meg");
    expect(await leagueTeamPage(db.pool, meg, team)).not.toBeNull();
    expect(await mayManageLeagueTeam(db.pool, meg, team)).toBe(true); // the Team Manager updates the team too
    expect(await mayManageLeagueTeam(db.pool, meg, team, true)).toBe(false); // but doesn't remove players
    expect((await myLeagueTeams(db.pool, "5550505")).map((t) => t.id)).toEqual([team]);
    // An Assistant Coach changes the Manager and Team Parent, never the Assistant Coach.
    expect(await saveLeagueStaff(deps(), al, team, { role: "TeamParent", first: "Pat", last: "Poe", cell: "4235550606" })).toEqual({ ok: true });
    expect(await removeLeagueStaff(deps(), al, team, "TeamParent")).toEqual({ ok: true });
    expect(await saveLeagueStaff(deps(), al, team, { role: "AsstCoach", first: "Zed", last: "Zee", cell: "4235550707" })).toMatchObject({ ok: false });
    expect(await removeLeagueStaff(deps(), al, team, "AsstCoach")).toMatchObject({ ok: false });
    // Replaced: the new one's login; the first no longer coaches here. Removed: neither does the second.
    expect(await saveLeagueStaff(deps(), mo, team, { role: "AsstCoach", first: "Bo", last: "Bell", cell: "4235550404" })).toEqual({ ok: true });
    expect([await coachRole("4235550303"), await coachRole("4235550404")]).toEqual([0, 1]);
    expect(await mayManageLeagueTeam(db.pool, al, team)).toBe(false);
    expect(await removeLeagueStaff(deps(), mo, team, "AsstCoach")).toEqual({ ok: true });
    expect(await coachRole("4235550404")).toBe(0);
  }, 120_000);

  it("wrong staff details are corrected: the same cell fixes that login's name; a new cell puts someone else in (Head Coach: League staff)", async () => {
    // As imported: the Manager was entered with the Head Coach's cell (the login is really the Manager's phone), not tied to
    // that login yet.
    expect(await saveLeagueStaff(deps(), dee, team, { role: "Manager", first: "AJ", last: "Jackson", cell: "4235550101" })).toEqual({ ok: true });
    await db.pool.query("update scenic_team_staff set coach_id = null where team_id = $1 and role = 'Manager'", [team]);
    // Only the team's coach or League staff; the Head Coach spot, League staff only.
    expect(await editLeagueStaff(deps(), sam, team, { role: "Manager" }, { first: "AJ", last: "Jackson", cell: "4235550101" })).toMatchObject({ ok: false });
    expect(await editLeagueStaff(deps(), mo, team, { role: "HeadCoach" }, { first: "Tristan", last: "Harrel", cell: "4235550808" })).toMatchObject({ ok: false });
    expect(await editLeagueStaff(deps(), dee, team, { role: "Manager" }, { first: "AJ", last: "Jackson", cell: "423" })).toMatchObject({ ok: false });
    expect(await editLeagueStaff(deps(), dee, team, { role: "Manager" }, { first: "=x", last: "Jackson", cell: "4235550101" })).toMatchObject({ ok: false });

    // The same cell: the login (the phone's) gets AJ's name and email.
    expect(await editLeagueStaff(deps(), dee, team, { role: "Manager", cell: "4235550101" }, { first: "AJ", last: "Jackson", cell: "4235550101", email: "aj@example.com" })).toEqual({ ok: true });
    const u = (await db.pool.query("select first_name, last_name, email, updated_by from users where coach_id = '5550101'")).rows[0];
    expect(u).toEqual({ first_name: "AJ", last_name: "Jackson", email: "aj@example.com", updated_by: "Dee X" });
    // A new cell for the Head Coach: Tristan gets his own login and the spot; AJ stays the Manager.
    expect(await editLeagueStaff(deps(), dee, team, { role: "HeadCoach" }, { first: "Tristan", last: "Harrel", cell: "4235550808", email: "th@example.com" })).toEqual({ ok: true });
    expect((await leagueStaff(db.pool, [team]))[team].map((m) => `${m.role} ${m.first} ${m.last} ${m.cell} ${m.email}`)).toEqual([
      "HeadCoach Tristan Harrel 4235550808 th@example.com",
      "Manager AJ Jackson 4235550101 aj@example.com",
    ]);
    const tristan = person((await db.pool.query<{ id: string }>("select coach_id as id from users where cell = '4235550808'")).rows[0].id, "Tristan");
    expect(await mayManageLeagueTeam(db.pool, tristan, team)).toBe(true);
    expect(await mayManageLeagueTeam(db.pool, mo, team, true)).toBe(false); // AJ's login: the Manager now, not the coach

    // Removing the Head Coach: League staff only; the team then has none.
    expect(await removeLeagueHeadCoach(deps(), tristan, team)).toMatchObject({ ok: false });
    expect(await removeLeagueHeadCoach(deps(), dee, team)).toEqual({ ok: true });
    expect((await leagueStaff(db.pool, [team]))[team].map((m) => m.role)).toEqual(["Manager"]);
  });

  it("its Team Manager adds players, fixes their information and adds staff, like the coaches; removing a player is the coaches'", async () => {
    expect(await saveLeagueStaff(deps(), mo, team, { role: "Manager", first: "AJ", last: "Jackson", cell: "4235550909" })).toEqual({ ok: true });
    const aj = person("5550909", "AJ");
    expect(await mayManageLeagueTeam(db.pool, aj, team)).toBe(true);
    expect(await mayManageLeagueTeam(db.pool, aj, team, true)).toBe(false);
    const p = (await addLeaguePlayer(deps(), aj, team, { first: "Ava", last: "Lee", jersey: "4" })) as { ok: true; id: string };
    expect(p.ok).toBe(true);
    expect(await setLeagueBirthdate(deps(), aj, team, p.id, "5/3/2015")).toEqual({ ok: true });
    expect(await saveLeagueStaff(deps(), aj, team, { role: "TeamParent", first: "Pat", last: "Poe", cell: "4235550606" })).toEqual({ ok: true });
    expect(await saveLeagueStaff(deps(), aj, team, { role: "AsstCoach", first: "Al", last: "Ash", cell: "4235550303" })).toMatchObject({ ok: false });
    expect(await removeLeaguePlayer(deps(), aj, p.id)).toMatchObject({ ok: false });
    expect(await removeLeaguePlayer(deps(), mo, p.id)).toEqual({ ok: true });
    expect(await mayManageLeagueTeam(db.pool, aj, orgCopy)).toBe(false); // an organization's team: kept there
    // Scenic City's Admins View As the team's Manager once it's in a current League.
    await grant(db.pool, "9913694 scenic-city Admin");
    expect(await adminCanSee(db.pool, dee.coachId, aj.coachId)).toBe(false); // not registered yet
    const prog = (
      await db.pool.query<{ id: string }>(
        "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'W', '2026-12-05', '2099-02-28', '2026-10-01', '2027-01-31', 't', 't') returning id::text",
      )
    ).rows[0].id;
    const pool = (
      await db.pool.query<{ id: string }>(
        `with d as (insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 5, 5) returning id),
              g as (insert into scenic_grade_groups (division_id, grade, level) select id, 5, 'COMP' from d returning id)
         insert into scenic_pools (group_id, name) select id, 'A' from g returning id::text`,
        [prog],
      )
    ).rows[0].id;
    await db.pool.query("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) values ($1, $2, $3, 't')", [prog, team, pool]);
    expect(await adminCanSee(db.pool, dee.coachId, aj.coachId)).toBe(true);
  });

  it("a Kindergarten or 1st Grade team takes 2 Assistant Coaches (both shown as Assistant Coach); other grades one", async () => {
    await db.pool.query("update scenic_teams set grade_low = 1, grade = 1, name = '1B Magic Gray' where id = $1", [team]);
    const add = (first: string, cell: string) => saveLeagueStaff(deps(), mo, team, { role: "AsstCoach", first, last: "Ash", cell });
    expect(await add("Al", "4235550303")).toEqual({ ok: true });
    expect(await add("Bo", "4235550404")).toEqual({ ok: true });
    expect(await add("Bo", "4235550404")).toEqual({ ok: true }); // the same person again: updated, not a third
    expect(await add("Cy", "4235550505")).toMatchObject({ ok: false, message: expect.stringContaining("already has 2 Assistant Coaches") });
    expect((await db.pool.query("select role from scenic_team_staff where team_id = $1 order by role", [team])).rows.map((r) => r.role)).toEqual(["AsstCoach", "AsstCoach2"]);
    expect((await leagueStaff(db.pool, [team]))[team].map((m) => `${m.role} ${m.first}`)).toEqual(["HeadCoach Mo", "AsstCoach Al", "AsstCoach Bo"]);
    expect((await myLeagueTeams(db.pool, (await db.pool.query("select coach_id from users where cell = '4235550404'")).rows[0].coach_id)).map((t) => t.id)).toEqual([team]);
    // Remove the first by their cell: the second stays; then a new one fills the open spot.
    expect(await removeLeagueStaff(deps(), mo, team, "AsstCoach", "4235550303")).toEqual({ ok: true });
    expect((await db.pool.query("select first_name from scenic_team_staff where team_id = $1", [team])).rows.map((r) => r.first_name)).toEqual(["Bo"]);
    expect(await add("Cy", "4235550505")).toEqual({ ok: true });
    // A 5th Grade team: adding again replaces its one Assistant Coach.
    await db.pool.query("update scenic_teams set grade_low = 5, grade = 5 where id = $1", [team]);
    await db.pool.query("delete from scenic_team_staff where team_id = $1", [team]);
    expect(await add("Al", "4235550303")).toEqual({ ok: true });
    expect(await add("Bo", "4235550404")).toEqual({ ok: true });
    expect((await db.pool.query("select first_name from scenic_team_staff where team_id = $1", [team])).rows.map((r) => r.first_name)).toEqual(["Bo"]);
  }, 120_000);
});
