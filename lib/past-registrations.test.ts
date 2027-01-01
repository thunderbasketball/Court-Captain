import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, grant } from "./testing/db";
import { HEADER, row } from "./testing/winter-registrations/fixtures";
import { loadRows } from "./testing/winter-registrations/import";
import { parseCsv } from "./csv";
import { playerRegistrations } from "./registrations-list";

describe("past Seasons on Registrations (Spring 2026, brought in from files)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  beforeEach(async () => db.reset());
  const NOW = new Date("2027-01-01T18:00:00Z");
  const owner = { coachId: "5551001", firstName: "Earl", lastName: "Epps", isDirector: false, thunderAreas: [] } as never;

  it("each past Season is its own card after the current ones, newest first, read only; Owners only", async () => {
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5551001', 'Earl', 'Epps', '4235551001')");
    await grant(db.pool, "5551001 thunder Owner");
    await loadRows(db.pool, parseCsv([HEADER, row({ rid: "1" })].join("\n")), NOW);
    await db.pool.query(
      `insert into past_registrations (registrant_id, season, level, team, first_name, last_name, gender, birthdate, total_fees, amount_paid, amount_remaining, imported_by)
       values ('spring-2026-9', 'Spring 2026', 'Local', '8B Butcher', 'Logan', 'Sanders', 'Boys', '2012-05-01', 350, 350, 0, 't'),
              ('fall-2026-9', 'Fall 2026', 'Local', null, 'Logan', 'Sanders', 'Boys', '2012-05-01', 200, 100, 100, 't')`,
    );
    const r = (await playerRegistrations({ pool: db.pool, now: () => NOW }, owner, "thunder"))!;
    expect(r.programs.slice(-2).map((p) => p.name)).toEqual(["Fall 2026", "Spring 2026"]);
    const past = r.rows.filter((x) => x.past);
    expect(past.map((x) => [x.program, x.team, x.grade, x.gradeSort])).toEqual([
      ["Fall 2026", null, "", 99],
      ["Spring 2026", "8B Butcher", "8", 8],
    ]);
    expect(r.rows.filter((x) => !x.past)).toHaveLength(1);
    expect(await playerRegistrations({ pool: db.pool, now: () => NOW }, { ...(owner as object), coachId: "5551002" } as never, "thunder")).toBeNull();
  });
});
