import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { addOfficialNote, officialNotes, removeOfficialNote } from "./official-notes";
import { createTestDb } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const ray = person("5550904", "Ray"); // on the game
const ann = person("5550905", "Ann"); // on the game too
const sam = person("5550902", "Sam"); // not an official on it

describe("officials' game notes", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("the game's officials write them (as many as needed), the writer takes theirs off", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550902', 'Sam', 'X', '4235550902'), ('5550904', 'Ray', 'X', '4235550904'), ('5550905', 'Ann', 'X', '4235550905');
       insert into organizations (slug, name, short_name, kind) values ('refs', 'Refs', 'Refs', 'Organization');`,
    );
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2026-12-31', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    const div = (await db.pool.query<{ id: string }>(`insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 4, 5) returning id::text`)).rows[0].id;
    await db.pool.query(
      `insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, created_by, updated_by) values
         ('5B Aces', 'Boys', 5, 5, 'COMP', '5550902', '5550902', 't', 't'), ('5B Bolts', 'Boys', 5, 5, 'COMP', '5550902', '5550902', 't', 't');
       insert into scenic_grade_groups (division_id, grade, level) values (${div}, 5, 'COMP');
       insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups;
       insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, t.id, (select id from scenic_pools), 't' from scenic_teams t;`,
    );
    const [a, b] = (await db.pool.query<{ id: string }>("select id::text from scenic_teams order by id")).rows.map((x) => x.id);
    const g = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side) values ($1, $2, '2026-12-05', $3, $4, 't', 'a') returning id::text`,
        [prog, div, a, b],
      )
    ).rows[0].id;
    await db.pool.query("insert into game_officials (matchup_id, position, officials_org, coach_id, assigned_by) values ($1, 1, 'refs', '5550904', 't'), ($1, 2, 'refs', '5550905', 't')", [g]);
    const deps = { pool: db.pool, now: () => new Date("2026-12-05T20:00:00Z") };

    expect(await addOfficialNote(deps, sam, g, "Hi")).toMatchObject({ ok: false });
    expect(await addOfficialNote(deps, ray, g, "  ")).toMatchObject({ ok: false, message: "Type the note." });
    expect(await addOfficialNote(deps, ray, g, "x".repeat(501))).toMatchObject({ ok: false });
    expect(await addOfficialNote(deps, ray, g, "Started 15 minutes late: the gym was locked.")).toEqual({ ok: true });
    expect(await addOfficialNote(deps, ann, g, "Scoreboard clock broken.")).toEqual({ ok: true });
    const list = await officialNotes(db.pool, [g]);
    expect(list.map((x) => [x.note, x.by])).toEqual([
      ["Started 15 minutes late: the gym was locked.", "Ray X"],
      ["Scoreboard clock broken.", "Ann X"],
    ]);
    expect(await removeOfficialNote(deps, ann, list[0].id)).toMatchObject({ ok: false }); // not hers
    expect(await removeOfficialNote(deps, ray, list[0].id)).toEqual({ ok: true });
    expect((await officialNotes(db.pool, [g])).map((x) => x.by)).toEqual(["Ann X"]);
  }, 120_000);
});
