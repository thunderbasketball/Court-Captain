import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/db";
import { countRegClick, findRegEvent, regSourceCounts, regSourceCountsAll, tagRegSource } from "./registration-links";

describe("tracked registration links", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  const now = new Date("2027-01-05T15:00:00Z");
  let prog = "";
  beforeEach(async () => {
    await db.reset();
    prog = (
      await db.pool.query<{ id: string }>(
        "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('Tournament', 'SC March Shootout', '2027-03-13', '2027-03-14', '2026-12-01', '2027-03-08', 't', 't') returning id::text",
      )
    ).rows[0].id;
  });

  it("finds the event by name or number, counts opens per word, and counts new teams tagged with it", async () => {
    expect((await findRegEvent(db.pool, "2027-SC-March-Shootout"))?.id).toBe(prog);
    expect((await findRegEvent(db.pool, prog))?.id).toBe(prog);
    expect(await findRegEvent(db.pool, "2027-Nope")).toBeNull();
    // Opens: a word that isn't a source (spaces, too long, an =formula) isn't counted.
    expect(await countRegClick(db.pool, prog, "Website", now)).toBe("website");
    expect(await countRegClick(db.pool, prog, "website", now)).toBe("website");
    expect(await countRegClick(db.pool, prog, "facebook", now)).toBe("facebook");
    expect(await countRegClick(db.pool, prog, "=cmd", now)).toBeNull();
    expect(await countRegClick(db.pool, prog, "a b", now)).toBeNull();
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Hal', 'X', '4235550001')");
    // Two new teams came through /website; a team registered without a link isn't counted.
    const team = async (name: string) =>
      (
        await db.pool.query<{ id: string }>(
          "insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, created_by, updated_by) values ($1, 'Boys', 5, 5, 'COMP', '5550001', 't', 't') returning id::text",
          [name],
        )
      ).rows[0].id;
    const [a, b, c] = [await team("Magic"), await team("Hawks"), await team("Lions")];
    const div = (await db.pool.query<{ id: string }>("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 5, 5) returning id::text", [prog])).rows[0].id;
    const grp = (await db.pool.query<{ id: string }>("insert into scenic_grade_groups (division_id, grade, level) values ($1, 5, 'COMP') returning id::text", [div])).rows[0].id;
    const pool = (await db.pool.query<{ id: string }>("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [grp])).rows[0].id;
    for (const t of [a, b, c]) await db.pool.query("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) values ($1, $2, $3, 't')", [prog, t, pool]);
    await tagRegSource(db.pool, prog, [a, b], "website");
    await tagRegSource(db.pool, prog, [a], "facebook"); // already tagged: kept
    await tagRegSource(db.pool, prog, [c], "=bad");
    expect(await regSourceCounts(db.pool, prog)).toEqual([
      { source: "website", opens: 2, teams: 2 },
      { source: "facebook", opens: 1, teams: 0 },
    ]);
    expect((await regSourceCountsAll(db.pool, [prog])).get(prog)).toHaveLength(2);
  }, 60_000);
});
