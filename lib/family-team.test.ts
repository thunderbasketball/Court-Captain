import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startSession } from "./auth/service";
import { myPlayers } from "./event-attendance";
import { familyTeams } from "./family-team";
import { mySeasonTeams } from "./my-league-teams";
import { createTestDb } from "./testing/db";

describe("parents' teams", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  const now = new Date("2026-11-25T15:00:00Z");
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("a verified parent is connected at login (Family, not staff) and sees only their players' teams, no other contacts", async () => {
    const q = (s: string, a: unknown[] = []) => db.pool.query(s, a);
    const deps = { pool: db.pool, now: () => now } as never;
    const user = (id: string, email: string | null, verified: string | null) =>
      q("insert into users (coach_id, first_name, last_name, cell, email, verified_email) values ($1, 'U', $1, $2, $3, $4)", [id, `423${id}`, email, verified]);
    await user("5550001", "Mom@x.com", "mom@x.com"); // verified parent
    await user("5550002", "dad@x.com", null); // parent, not verified
    await user("5550003", "c@x.com", "c@x.com"); // a parent who coaches
    await user("5550004", "n@x.com", "n@x.com"); // nobody's parent
    const reg = (id: string, first: string, p1: string, p2: string | null) =>
      q(
        `insert into registrations (registrant_id, registration_id, first_name, last_name, gender, grade, grade_sort, program, parent1_cell, parent2_cell, raw, imported_at, imported_by)
         values ($1, $1, $2, 'Lee', 'Girls', '4', 4, 'x', $3, $4, '{}', now(), 'x')`,
        [id, first, p1, p2],
      );
    await reg("r1", "Ann", "4235550001", "4235550002");
    await reg("r2", "Bea", "4235550003", null);
    const team = async (name: string) => (await q("insert into teams (name, gender, grades, grade_sort, level, created_by) values ($1, 'Girls', '{4}', 4, 'REC', 'x') returning id::text", [name])).rows[0].id as string;
    const a = await team("4G A");
    const b = await team("4G B");
    for (const [t, p, first] of [[a, "r1", "Ann"], [a, "r2", "Bea"]] as const)
      await q("insert into team_players (team_id, registrant_id, first_name, last_name, gender, grade, grade_sort, rostered_by, rostered_at) values ($1, $2, $3, 'Lee', 'Girls', '4', 4, 'x', now())", [t, p, first]);
    await q("insert into team_uniforms (team_id, registrant_id, number, size, updated_by, updated_at) values ($1, 'r1', '5', 'YL', 'x', now())", [a]);
    await q("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550003', 'HeadCoach', 'x')", [b]);

    const roles = async (id: string) => {
      await startSession(deps, db.pool, id);
      return (await q("select org || ':' || role as r, 1 from org_roles where coach_id = $1 and org = 'thunder' order by 1", [id])).rows.map((x) => x.r);
    };
    expect(await roles("5550001")).toEqual(["thunder:Family"]);
    expect(await roles("5550001")).toEqual(["thunder:Family"]); // again: the same
    expect(await roles("5550002")).toEqual([]);
    expect(await roles("5550003")).toEqual([]);
    expect(await roles("5550004")).toEqual([]);
    // A verified parent of a Thunder tryout sign-up (Dec 21: Spring registration) is connected too; not an unverified one.
    await user("5550005", "t@x.com", "t@x.com");
    await user("5550006", "u@x.com", null);
    const prog = (await q("insert into player_programs (org, name, reg_opens, created_by, tryouts) values ('thunder', 'Spring 2027', '2026-12-01', 'x', true) returning id")).rows[0].id;
    for (const cell of ["4235550005", "4235550006"])
      await q(
        `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email, coach_interest)
         values ($1, 'Cy' || right($2, 1), 'Day', 'Boys', '4', '2017-01-01', 'School', 'P Day', $2, 'p@x.com', 'none')`,
        [prog, cell],
      );
    expect(await roles("5550005")).toEqual(["thunder:Family"]);
    expect(await roles("5550006")).toEqual([]);
    // A verified 2nd parent on a tryout sign-up too.
    await user("5550007", "s@x.com", "s@x.com");
    await q("update tryout_signups set parent2_name = 'S Day', parent2_cell = '4235550007' where parent_cell = '4235550005'");
    expect(await roles("5550007")).toEqual(["thunder:Family"]);

    expect(await familyTeams(deps, "5550004")).toBeNull();
    expect(await familyTeams(deps, "5550002")).toEqual({ verified: false, teams: [] });
    const f = (await familyTeams(deps, "5550001"))!;
    expect(f.teams).toMatchObject([{ name: "4G A", kids: [{ name: "Ann Lee", number: "5", size: "YL" }], roster: [{ name: "Ann L.", number: "5" }, { name: "Bea L.", number: null }], staff: [] }]);
    expect(JSON.stringify(f)).not.toContain("4235550003"); // another family's cell
    await q("delete from team_players where registrant_id = 'r1'"); // off the team: gone at once
    expect((await familyTeams(deps, "5550001"))!.teams).toEqual([]);
  }, 120_000);

  it("Spring parents (Dec 24, part B): a player on a Winter team and a Spring team shows both, by season; RSVPs and ⭐ My teams too", async () => {
    await db.reset();
    const q = (s: string, a: unknown[] = []) => db.pool.query(s, a);
    const deps = { pool: db.pool, now: () => now } as never;
    await q("insert into users (coach_id, first_name, last_name, cell, email, verified_email) values ('5550011', 'Mo', 'M', '4235550011', 'mo@x.com', 'mo@x.com')");
    await q("insert into org_features (org, feature, source) values ('thunder', 'court-players', 'setup') on conflict do nothing");
    const prog = async (name: string, starts: string, ends: string) =>
      (await q("insert into player_programs (org, kind, name, reg_opens, starts_on, ends_on, created_by) values ('thunder', 'Season', $1, '2026-08-01', $2, $3, 'x') returning id", [name, starts, ends])).rows[0].id;
    const winter = await prog("Winter 26/27", "2026-11-01", "2027-02-28");
    const spring = await prog("Spring 2027", "2027-03-01", "2027-07-25");
    const team = async (name: string, program: number) =>
      (await q("insert into teams (name, gender, grades, grade_sort, level, created_by, program_id) values ($1, 'Girls', '{4}', 4, 'REC', 'x', $2) returning id::text", [name, program])).rows[0].id as string;
    const w = await team("4G Winter", winter);
    const s = await team("4G Spring", spring);
    await q(
      `insert into registrations (registrant_id, registration_id, first_name, last_name, gender, grade, grade_sort, program, raw, imported_at, imported_by, parent1_first, parent1_last, parent1_cell, program_id)
       values ('r9', 'r9', 'Ann', 'Lee', 'Girls', '4', 4, 'Winter', '{}', now(), 'x', 'Mo', 'M', '4235550011', $1)`,
      [winter],
    );
    const signup = (
      await q(
        `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email)
         values ($1, 'Ann', 'Lee', 'Girls', '4', '2016-05-01', 'School', 'Mo M', '4235550011', 'mo@x.com') returning id::text`,
        [spring],
      )
    ).rows[0].id;
    const roster = (teamId: string, reg: string) =>
      q("insert into team_players (team_id, registrant_id, first_name, last_name, gender, grade, grade_sort, rostered_by, rostered_at) values ($1, $2, 'Ann', 'Lee', 'Girls', '4', 4, 'x', now())", [teamId, reg]);
    await roster(w, "r9");
    // Signed up for Spring but not on a Spring roster yet: only the Winter team.
    expect((await familyTeams(deps, "5550011"))!.teams.map((t) => [t.name, t.season])).toEqual([["4G Winter", "Winter 26/27"]]);
    await roster(s, `tryout-${signup}`);
    expect((await familyTeams(deps, "5550011"))!.teams.map((t) => [t.name, t.season])).toEqual([
      ["4G Winter", "Winter 26/27"],
      ["4G Spring", "Spring 2027"],
    ]);
    const viewer = { coachId: "5550011", cell: "4235550011" } as never;
    expect(await myPlayers(db.pool, viewer, { org: "thunder", teamId: s })).toEqual([{ player: `tryout-${signup}`, firstName: "Ann" }]);
    expect((await mySeasonTeams(db.pool, "5550011", now)).map((t) => [t.name, t.as])).toEqual([
      ["4G Winter", "Parent"],
      ["4G Spring", "Parent"],
    ]);
    // Without CourtPlayers, no parent teams in ⭐ My teams.
    await q("delete from org_features where org = 'thunder' and feature = 'court-players'");
    expect(await mySeasonTeams(db.pool, "5550011", now)).toEqual([]);
  }, 120_000);
});
