import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, grant } from "./testing/db";
import { gymScoresheets, ineligibleLine } from "./scoresheets";

describe("printable scoresheets", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const deps = () => ({ pool: db.pool });
  const person = (coachId: string) => ({ coachId, firstName: "P", lastName: "X", isDirector: false }) as never;
  const fay = person("5550004");
  let gym = "";

  beforeEach(async () => {
    await db.reset();
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550004', 'Fay', 'X', '4235550004'),
         ('5550002', 'Sam', 'Lee', '4235550002'), ('5550003', 'Bo', 'Fay', '4235550003')`,
    );
    await grant(db.pool, "5550004 scenic-city Director");
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter League', '2026-12-05', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    await db.pool.query("insert into partners (name, kind, hosts_games, registers_teams, approved, created_by) values ('Baylor School', 'School', true, false, true, 't')");
    gym = (
      await db.pool.query<{ id: string }>(
        "insert into partner_gyms (partner_id, name, address, created_by) select id, 'Main Gym', '171 Baylor School Rd', 't' from partners returning id::text",
      )
    ).rows[0].id;
    await db.pool.query(
      `insert into partner_courts (gym_id, name, created_by) values (${gym}, 'Court 1', 't'), (${gym}, 'Court 2', 't');
       insert into game_days (day, created_by) values ('2026-12-05', 't');
       insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 5, 6);
       insert into scenic_grade_groups (division_id, grade, level) select id, 5, 'COMP' from scenic_divisions;
       insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups;
       insert into org_teams (org, name, gender, grade_low, grade, level, created_by)
         select slug, 'Hawks 5B', 'Boys', 5, 5, 'COMP', 't' from organizations where slug = 'scenic-city';
       insert into org_team_players (team_id, first_name, last_name, grade, jersey, added_by)
         select id, 'Zed', 'Adams', 5, '23', 't' from org_teams union all select id, 'Al', 'Brown', 5, '4', 't' from org_teams
         union all select id, 'Cy', 'Cole', 5, null, 't' from org_teams;
       insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, coach_id, created_by, updated_by, org_team_id)
         select 'Hawks 5B', 'Boys', 5, 5, 'COMP', '5550002', '5550002', 't', 't', id from org_teams;
       insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, coach_id, created_by, updated_by)
         values ('Magic', 'Boys', 5, 5, 'COMP', '5550003', '5550003', 't', 't'), ('Solo', 'Boys', 5, 5, 'COMP', '5550003', '5550003', 't', 't');
       insert into scenic_registrations (program_id, team_id, pool_id, registered_by)
         select ${prog}, t.id, (select id from scenic_pools), 't' from scenic_teams t;`,
    );
    const team = async (n: string) => (await db.pool.query<{ id: string }>("select id::text from scenic_teams where name = $1", [n])).rows[0].id;
    const court = async (n: string) => (await db.pool.query<{ id: string }>("select id::text from partner_courts where name = $1", [n])).rows[0].id;
    const [hawks, magic, solo, c1, c2] = [await team("Hawks 5B"), await team("Magic"), await team("Solo"), await court("Court 1"), await court("Court 2")];
    const [a, b] = [hawks, magic].sort((x, y) => Number(x) - Number(y));
    await db.pool.query(
      `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
       select $1, id, '2026-12-05', $2, $3, 't', $4, $5, '10:00' from scenic_divisions`,
      [prog, a, b, a === hawks ? "a" : "b", c2],
    );
    await db.pool.query(
      `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, court_key, starts)
       select $1, id, '2026-12-05', $2, null, 't', $3, '09:00' from scenic_divisions`,
      [prog, solo, c1],
    );
  });

  it("a page per game at the gym, by court then time, with Home/Away, coaches and rosters by jersey; Schedulers only", async () => {
    expect(await gymScoresheets(deps(), fay, "2026-12-05", `p${gym}`)).toBeNull(); // not a Scheduler yet
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550004', 'scenic-city', 'scheduling', 't')");
    expect(await gymScoresheets(deps(), fay, "2026-12-5", `p${gym}`)).toBeNull();
    expect(await gymScoresheets(deps(), fay, "2026-12-05", "x1")).toBeNull();
    const r = (await gymScoresheets(deps(), fay, "2026-12-05", `p${gym}`))!;
    expect(r).toMatchObject({ gym: "Main Gym", host: "Baylor School", date: "2026-12-05" });
    expect(r.sheets.map((s) => [s.court, s.starts, s.home?.name ?? "TBD", s.away?.name ?? "TBD"])).toEqual([
      ["Court 1", "09:00", "Solo", "TBD"],
      ["Court 2", "10:00", "Hawks 5B", "Magic"],
    ]);
    expect(r.sheets[1]).toMatchObject({ league: "Winter League", division: "Boys 5th–6th", minutes: 55, address: "171 Baylor School Rd" });
    expect(r.sheets[1].home).toEqual({
      name: "Hawks 5B",
      level: "COMP",
      coach: "Sam Lee",
      players: [
        { jersey: "4", name: "Al Brown" },
        { jersey: "23", name: "Zed Adams" },
        { jersey: null, name: "Cy Cole" },
      ],
    });
    expect(r.sheets[1].away).toEqual({ name: "Magic", level: "COMP", coach: "Bo Fay", players: [] });
    expect(r.sheets[1].suspended).toEqual([]);
    expect((await gymScoresheets(deps(), fay, "2026-12-12", `p${gym}`))!.sheets).toEqual([]);
  });

  it("a player on two rosters against the rules is marked ineligible on both teams' sheets, until the League marks it", async () => {
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550004', 'scenic-city', 'scheduling', 't')");
    await db.pool.query("update org_team_players set birthdate = '2015-05-01' where first_name = 'Al'");
    await db.pool.query(
      "insert into scenic_team_players (team_id, first_name, last_name, birthdate, grade, jersey, added_by) select id, 'Al', 'Brown', '2015-05-01', 5, '9', 't' from scenic_teams where name in ('Magic')",
    );
    const at = { pool: db.pool, now: () => new Date("2026-12-04T15:00:00Z") };
    const s = (await gymScoresheets(at, fay, "2026-12-05", `p${gym}`))!.sheets[1];
    expect(s.home!.players.map((p) => [p.name, !!p.ineligible])).toEqual([["Al Brown", true], ["Zed Adams", false], ["Cy Cole", false]]);
    expect(s.away!.players).toEqual([{ jersey: "9", name: "Al Brown", ineligible: true }]);
    expect(ineligibleLine(s.home)).toBe("INELIGIBLE (on two rosters): #4 Al Brown. May not play until the League clears it.");
    const { rosterReport } = await import("./roster-conflicts");
    const prog = (await db.pool.query<{ id: string }>("select id::text from scenic_programs")).rows[0].id;
    const pair = (await rosterReport(db.pool, prog, at.now())).conflicts[0].pair;
    await db.pool.query("insert into roster_conflict_reviews (program_id, pair, decision, reviewed_by, reviewed_at) values ($1, $2, 'different', 't', now())", [prog, pair]);
    const after = (await gymScoresheets(at, fay, "2026-12-05", `p${gym}`))!.sheets[1];
    expect([ineligibleLine(after.home), ineligibleLine(after.away)]).toEqual([null, null]);
  });

  it("a suspended player or coach is noted by name: a 1st ejection sits out the team's next game, a 2nd the League's next 3 Game Days (a coach: all their teams)", async () => {
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550004', 'scenic-city', 'scheduling', 't')");
    const first = (
      await db.pool.query<{ id: string; prog: string; div: string; a: string; b: string; side: string; ck: string }>(
        "select id::text, program_id::text as prog, division_id::text as div, team_a::text as a, team_b::text as b, home_side as side, court_key as ck from scenic_matchups where team_b is not null",
      )
    ).rows[0];
    const c1 = (await db.pool.query<{ ck: string }>("select court_key as ck from scenic_matchups where team_b is null")).rows[0].ck;
    const team = async (n: string) => (await db.pool.query<{ id: string }>("select id::text from scenic_teams where name = $1", [n])).rows[0].id;
    const [hawks, magic, solo] = [await team("Hawks 5B"), await team("Magic"), await team("Solo")];
    const game = async (day: string, a = first.a, b = first.b, side = first.side, ck = first.ck) =>
      (
        await db.pool.query<{ id: string }>(
          `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
           values ($1, $2, $3, $4, $5, 't', $6, $7, '10:00') returning id::text`,
          [first.prog, first.div, day, a, b, side, ck],
        )
      ).rows[0].id;
    const d12 = await game("2026-12-12");
    for (const d of ["2026-12-19", "2027-01-09", "2027-01-23"]) await game(d);
    // Bo (Magic's Head Coach) also coaches Solo: Solo hosts the Hawks on Court 1 on Jan 16 (home either way).
    const [sa, sb] = [solo, hawks].sort((x, y) => Number(x) - Number(y));
    await game("2027-01-16", sa, sb, sa === solo ? "a" : "b", c1);
    const eject = (m: string, teamId: string, who: string, key: string, name: string) =>
      db.pool.query(
        "insert into game_incidents (matchup_id, team_id, kind, who, person_key, person_name, noted_by, noted_by_id, noted_at) values ($1, $2, 'ejection', $3, $4, $5, 'Fay X', '5550004', now())",
        [m, teamId, who, key, name],
      );
    await eject(first.id, hawks, "player", "o1", "#4 Al Brown");
    await eject(first.id, magic, "coach", "c5550003", "Bo Fay (Head Coach)");
    const hawksSide = (first.side === "a") === (first.a === hawks) ? "home" : "away";
    const magicSide = hawksSide === "home" ? "away" : "home";
    const on = async (day: string) =>
      (await gymScoresheets(deps(), fay, day, `p${gym}`))!.sheets.flatMap((s) => (s.suspended ?? []).map((x) => [s.court, x.side, x.line]));
    expect(await on("2026-12-05")).toEqual([]); // not before
    expect(await on("2026-12-12")).toEqual([
      ["Court 2", magicSide, "SUSPENDED: Bo Fay (coach). 1st ejection (Dec 5): sits out this game. May attend in the stands, not on the bench."],
      ["Court 2", hawksSide, "SUSPENDED: #4 Al Brown. 1st ejection (Dec 5): sits out this game. May sit on the bench, not dressed out."],
    ]);
    expect(await on("2026-12-19")).toEqual([]); // served
    await eject(d12, hawks, "player", "o1", "#4 Al Brown"); // his 2nd
    await eject(d12, magic, "coach", "c5550003", "Bo Fay (Head Coach)"); // his 2nd
    const coach2 = "SUSPENDED: Bo Fay (coach). 2nd ejection (Dec 12): out for 3 Game Days (through Jan 16), OUT of the gym, all their teams.";
    const player2 = "SUSPENDED: #4 Al Brown. 2nd ejection (Dec 12): out for 3 Game Days (through Jan 16), OUT of the gym.";
    expect(await on("2026-12-19")).toEqual([
      ["Court 2", magicSide, coach2],
      ["Court 2", hawksSide, player2],
    ]);
    expect(await on("2027-01-09")).toHaveLength(2);
    // The 3rd Game Day: Bo's other team (Solo) too.
    expect(await on("2027-01-16")).toEqual([
      ["Court 1", "home", coach2], // Solo hosts
      ["Court 1", "away", player2],
    ]);
    expect(await on("2027-01-23")).toEqual([]); // past 3 Game Days
  });
});
