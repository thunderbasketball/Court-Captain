import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { unregisteredTeams } from "./current-registrations";
import { createTestDb } from "./testing/db";

describe("Teams card: not registered", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("a team whose Season hasn't started isn't counted as not registered (Earl, Dec 31)", async () => {
    const q = db.pool;
    await q.query("insert into organizations (slug, name, short_name, kind) values ('hoops', 'Hoops Club', 'Hoops', 'Club')");
    const spring = (
      await q.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by) values ('thunder', 'Season', 'Spring 2027', '2026-12-01', '2027-03-01', 'x') returning id::text",
      )
    ).rows[0].id;
    await q.query(
      `insert into org_teams (org, name, gender, grade_low, grade, level, created_by, season_id) values
         ('hoops', '4B Now', 'Boys', 4, 4, 'REC', 't', null), ('hoops', '4B Spring', 'Boys', 4, 4, 'REC', 't', $1)`,
      [spring],
    );
    expect(await unregisteredTeams(q, "hoops", new Date("2027-01-15T15:00:00Z"))).toEqual({ total: 2, unregistered: 1 });
    expect(await unregisteredTeams(q, "hoops", new Date("2027-03-02T15:00:00Z"))).toEqual({ total: 2, unregistered: 2 }); // Spring started
  });
});
