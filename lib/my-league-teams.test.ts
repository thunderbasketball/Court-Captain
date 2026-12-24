import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { myLeagueTeams, myLeagueTeamsByRole, mySeasonTeams, teamOrgs } from "./my-league-teams";
import { createTestDb } from "./testing/db";

describe("My teams on an organization's main page (logged in)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const one = async (sql: string, p: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, p)).rows[0]?.id;
  const NOW = new Date("2026-11-28T15:00:00Z");

  it("a coach's or staff's teams in current League programs: on its own organization's page, and all of them on the League's; parents only with CourtPlayers", async () => {
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Co', 'A', '4235550001'), ('5550002', 'Mo', 'B', '4235550002')",
    );
    await db.pool.query("insert into organizations (slug, name, short_name, kind) values ('club', 'Club', 'CL', 'Organization')");
    const prog = await one(
      "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'W', '2026-12-05', '2027-02-28', '2026-10-01', '2027-01-31', 't', 't') returning id::text",
    );
    const div = await one("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 5, 5) returning id::text", [prog]);
    const g = await one("insert into scenic_grade_groups (division_id, grade, level) values ($1, 5, 'REC') returning id::text", [div]);
    const pool = await one("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [g]);
    // A Thunder team (Co is its Assistant Coach), a club's team (Co coaches it), and one nobody here is on.
    const thunder = await one("insert into teams (name, gender, grades, grade_sort, level, created_by) values ('5B T', 'Boys', '{5}', 5, 'REC', 't') returning id::text");
    await db.pool.query("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550001', 'AsstCoach', 't')", [thunder]);
    const clubTeam = await one("insert into org_teams (org, name, gender, grade_low, grade, level, created_by) values ('club', '5B C', 'Boys', 5, 5, 'REC', 't') returning id::text");
    await db.pool.query("insert into org_team_coaches (team_id, coach_id, role, added_by) values ($1, '5550001', 'HeadCoach', 't')", [clubTeam]);
    const league = async (name: string, link: { thunder?: string; org?: string }) => {
      const id = await one(
        `insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, thunder_team_id, org_team_id, created_by, updated_by)
         values ($1, 'Boys', 5, 5, 'REC', '5550002', '5550002', $2, $3, 't', 't') returning id::text`,
        [name, link.thunder ?? null, link.org ?? null],
      );
      await db.pool.query("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) values ($1, $2, $3, 't')", [prog, id, pool]);
      return id!;
    };
    const t = await league("5B T", { thunder });
    const c = await league("5B C", { org: clubTeam });
    await league("5B Solo", {}); // Mo's own League team, not Co's

    expect(await myLeagueTeams(db.pool, "5550001", "thunder", NOW, false)).toEqual([t]);
    expect(await myLeagueTeams(db.pool, "5550001", "club", NOW, false)).toEqual([c]);
    expect((await myLeagueTeams(db.pool, "5550001", "scenic-city", NOW, true)).sort()).toEqual([t, c].sort()); // the League: all of them
    // Split by role (the League page's See it as): both as their coach, none as a parent.
    expect(await myLeagueTeamsByRole(db.pool, "5550001", "scenic-city", NOW, true)).toEqual({ coach: [t, c].sort(), parent: [] });
    expect(await myLeagueTeams(db.pool, "5550002", "thunder", NOW, false)).toEqual([]);
    expect(await myLeagueTeams(db.pool, "5550001", "thunder", new Date("2027-04-01T15:00:00Z"), false)).toEqual([]); // the season's over

    // Each team's own organization (the new site lands a coach or parent there; Mo's solo team is the League's).
    const solo = await one("select id::text from scenic_teams where name = '5B Solo'");
    expect(await teamOrgs(db.pool, [t, c, solo!])).toEqual({ [t]: "thunder", [c]: "club", [solo!]: "scenic-city" });

    // A parent (Fay): her cell on the registration of a player on the Thunder team, her email verified, while Thunder has
    // CourtPlayers (Earl, Dec 10: no Parent view without it).
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell, email, verified_email) values ('5550005', 'Fay', 'X', '4235550005', 'f@x.org', 'f@x.org')",
    );
    await db.pool.query(
      `insert into registrations (registrant_id, registration_id, first_name, last_name, gender, grade, grade_sort, program, raw, imported_at,
                                  imported_by, parent1_first, parent1_last, parent1_cell)
       values ('r1', 'r1', 'Kid', 'X', 'Boys', '5', 5, 'x', '{}', now(), 'x', 'Fay', 'X', '4235550005')`,
    );
    await db.pool.query(
      `insert into team_players (team_id, registrant_id, first_name, last_name, gender, grade, grade_sort, rostered_by, rostered_at)
       values ($1, 'r1', 'Kid', 'X', 'Boys', '5', 5, 'x', now())`,
      [thunder],
    );
    await db.pool.query("insert into org_features (org, feature, source) values ('thunder', 'court-players', 'setup') on conflict do nothing");
    expect(await myLeagueTeamsByRole(db.pool, "5550005", "thunder", NOW, false)).toEqual({ coach: [], parent: [t] });
    await db.pool.query("delete from org_features where org = 'thunder' and feature = 'court-players'");
    expect(await myLeagueTeamsByRole(db.pool, "5550005", "thunder", NOW, false)).toEqual({ coach: [], parent: [] });
  });

  it("⭐ My teams by season: the team staff's Thunder teams in Seasons not yet ended, with the League team each plays as", async () => {
    await db.reset();
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550101', 'Earl', 'E', '4235550101'), ('5550102', 'Pat', 'P', '4235550102')");
    const winter = await one("insert into player_programs (org, kind, name, reg_opens, created_by) values ('thunder', 'Season', 'Winter 26/27', '2026-09-01', 'x') returning id::text");
    const spring = await one(
      "insert into player_programs (org, kind, name, reg_opens, starts_on, ends_on, created_by) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', '2027-07-25', 'x') returning id::text",
    );
    const fall = await one(
      "insert into player_programs (org, kind, name, reg_opens, starts_on, ends_on, created_by) values ('thunder', 'Season', 'Fall 2026', '2026-06-01', '2026-08-01', '2026-11-01', 'x') returning id::text",
    );
    const team = (name: string, program: string) =>
      one("insert into teams (name, gender, grades, grade_sort, level, created_by, program_id) values ($1, 'Girls', '{4}', 4, 'REC', 'x', $2) returning id::text", [name, program]);
    const w = await team("4G Epps", winter!);
    const s = await team("4G Epps", spring!);
    const f = await team("4G Old", fall!);
    const other = await team("5G Other", spring!);
    for (const id of [w, s, f]) await db.pool.query("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550101', 'HeadCoach', 't')", [id]);
    await db.pool.query("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550102', 'HeadCoach', 't')", [other]);
    const league = await one("insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, thunder_team_id, created_by, updated_by) values ('4G Thunder Epps', 'Girls', 4, 4, 'REC', '5550101', '5550101', $1, 't', 't') returning id::text", [w]);
    expect(await mySeasonTeams(db.pool, "5550101", NOW)).toEqual([
      { id: w, name: "4G Epps", gender: "Girls", season: "Winter 26/27", leagueTeam: league, as: "Coach" },
      { id: s, name: "4G Epps", gender: "Girls", season: "Spring 2027", leagueTeam: null, as: "Coach" },
    ]);
    expect(await mySeasonTeams(db.pool, "5550199", NOW)).toEqual([]);
  });
});
