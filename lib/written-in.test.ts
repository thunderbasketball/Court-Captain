import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { addWrittenIn, fixWrittenIn, gameWrittenIn, removeWrittenIn, writtenInTodo } from "./written-in";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const eve = person("5550901", "Eve"); // the League's Director of Scores
const sam = person("5550902", "Sam"); // a Head Coach: can't report or fix
const bo = person("5550903", "Bo"); // Thunder's Admin: the Aces are Thunder's team

describe("players written in", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("the game's Scorers report it with details; a To Do for the team's organization and the League until marked fixed", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550901', 'Eve', 'X', '4235550901'),
         ('5550902', 'Sam', 'X', '4235550902'), ('5550903', 'Bo', 'X', '4235550903')`,
    );
    await grant(db.pool, "5550901 scenic-city Director", "5550903 thunder Admin");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550901', 'scenic-city', 'scores', 't')");
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2026-12-31', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    const div = (await db.pool.query<{ id: string }>(`insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 4, 5) returning id::text`)).rows[0].id;
    await db.pool.query(
      `insert into org_teams (org, name, gender, grade_low, grade, level, created_by) values ('thunder', '5B Aces', 'Boys', 5, 5, 'COMP', 't');
       insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, created_by, updated_by, org_team_id)
         select '5B Aces', 'Boys', 5, 5, 'COMP', '5550902', '5550902', 't', 't', id from org_teams;
       insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, created_by, updated_by)
         values ('5B Bolts', 'Boys', 5, 5, 'COMP', '5550902', '5550902', 't', 't');`,
    );
    await db.pool.query(`insert into scenic_grade_groups (division_id, grade, level) values (${div}, 5, 'COMP')`);
    await db.pool.query("insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups");
    await db.pool.query(`insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, t.id, (select id from scenic_pools), 't' from scenic_teams t`);
    const [aces, bolts] = (await db.pool.query<{ id: string }>("select id::text from scenic_teams order by id")).rows.map((x) => x.id);
    const g = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side) values ($1, $2, '2026-12-05', $3, $4, 't', 'a') returning id::text`,
        [prog, div, aces, bolts],
      )
    ).rows[0].id;
    const deps = { pool: db.pool, now: () => new Date("2026-12-05T20:00:00Z") };

    // Only the game's Scorers; the team and details are required.
    expect(await addWrittenIn(deps, sam, g, { side: "home", details: "#3 Al" })).toMatchObject({ ok: false });
    expect(await addWrittenIn(deps, eve, g, { side: "home", details: "  " })).toMatchObject({ ok: false, message: expect.stringContaining("which players") });
    expect(await addWrittenIn(deps, eve, g, { details: "#3 Al" })).toMatchObject({ ok: false, message: "Pick the team." });
    expect(await addWrittenIn(deps, eve, g, { side: "home", details: "x".repeat(501) })).toMatchObject({ ok: false });
    expect(await addWrittenIn(deps, eve, g, { side: "home", details: "#3 Al Day, not on the roster" })).toEqual({ ok: true });
    expect(await addWrittenIn(deps, eve, g, { side: "away", details: "#9 Cy" })).toEqual({ ok: true });
    const list = await gameWrittenIn(db.pool, [g]);
    expect(list.map((x) => [x.side, x.team, x.details, x.reportedBy, x.fixedBy])).toEqual([
      ["home", "5B Aces", "#3 Al Day, not on the roster", "Eve X", null],
      ["away", "5B Bolts", "#9 Cy", "Eve X", null],
    ]);

    // The League sees both; Thunder only its own team's; another organization none.
    expect((await writtenInTodo(db.pool, "scenic-city")).map((x) => x.team)).toEqual(["5B Aces", "5B Bolts"]);
    expect(await writtenInTodo(db.pool, "thunder")).toMatchObject([{ team: "5B Aces", away: "5B Bolts", home: "5B Aces", program: "Winter", day: "2026-12-05" }]);
    expect(await writtenInTodo(db.pool, "nobody")).toEqual([]);

    // Fixed: by the team's organization's or the League's Owners and Admins only; then off the To Do, kept on the game.
    expect(await fixWrittenIn(deps, sam, list[0].id)).toMatchObject({ ok: false });
    expect(await fixWrittenIn(deps, bo, list[1].id)).toMatchObject({ ok: false }); // not Thunder's team
    expect(await fixWrittenIn(deps, bo, list[0].id)).toEqual({ ok: true });
    expect(await writtenInTodo(db.pool, "thunder")).toEqual([]);
    expect((await writtenInTodo(db.pool, "scenic-city")).map((x) => x.team)).toEqual(["5B Bolts"]);
    expect((await gameWrittenIn(db.pool, [g]))[0].fixedBy).toBe("Bo X");

    // Taken off (reported by mistake): the Scorers only.
    expect(await removeWrittenIn(deps, sam, list[1].id)).toMatchObject({ ok: false });
    expect(await removeWrittenIn(deps, eve, list[1].id)).toEqual({ ok: true });
    expect(await writtenInTodo(db.pool, "scenic-city")).toEqual([]);
  }, 120_000);
});
