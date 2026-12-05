import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { hostOfficials, money, officialPay, setOfficialPay, toCents } from "./official-pay";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const dee = person("9913694", "Dee"); // Scenic City Admin (the League's)
const sam = person("5550402", "Sam"); // nobody

describe("officials' pay", () => {
  it("reads dollars per game", () => {
    expect([toCents("25"), toCents("$27.50"), toCents(""), toCents("2.505"), toCents("-3"), toCents("1001")]).toEqual([2500, 2750, null, undefined, undefined, undefined]);
    expect([money(2500), money(2750)]).toEqual(["$25", "$27.50"]);
  });

  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("the League sets a rate per Level; the hosting site sees each official's games and what it owes", async () => {
    const deps = { pool: db.pool, now: () => new Date("2026-12-01T12:00:00Z") };
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell, email) values ('9913694', 'Dee', 'X', '4239913694', null), ('5550402', 'Sam', 'X', '4235550402', null),
         ('5550501', 'Ann', 'Ref', '4235550501', 'ann@example.com'), ('5550502', 'Bo', 'Whistle', '4235550502', null)`,
    );
    await grant(db.pool, "9913694 scenic-city Admin");
    await db.pool.query("insert into organizations (slug, name, short_name, kind) values ('host', 'Host Rec', 'Host', 'Organization'), ('refs', 'Refs', 'Refs', 'Organization')");
    await db.pool.query("insert into org_officials (org, coach_id, added_by, level) values ('refs', '5550501', 't', 'Certified'), ('refs', '5550502', 't', 'Student')");
    const gym = (await db.pool.query<{ id: string }>("insert into gyms (name, org) values ('Host Gym', 'host') returning id::text")).rows[0].id;
    const court = (await db.pool.query<{ id: string }>("insert into courts (gym_id, name) values ($1, 'Main') returning id::text", [gym])).rows[0].id;
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2026-12-31', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    const div = (await db.pool.query<{ id: string }>(`insert into scenic_divisions (program_id, gender, grade_low, grade_high) values (${prog}, 'Boys', 4, 5) returning id::text`)).rows[0].id;
    await db.pool.query(
      `insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, created_by, updated_by) values
         ('5B Aces', 'Boys', 5, 5, 'COMP', '5550402', 't', 't'), ('5B Bolts', 'Boys', 5, 5, 'COMP', '5550402', 't', 't'),
         ('5B Cats', 'Boys', 5, 5, 'COMP', '5550402', 't', 't')`,
    );
    await db.pool.query(`insert into scenic_grade_groups (division_id, grade, level) values (${div}, 5, 'COMP')`);
    await db.pool.query("insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups");
    await db.pool.query(`insert into scenic_registrations (program_id, team_id, pool_id, registered_by) select ${prog}, t.id, (select id from scenic_pools), 't' from scenic_teams t`);
    const [aces, bolts, cats] = (await db.pool.query<{ id: string }>("select id::text from scenic_teams order by id")).rows.map((x) => x.id);
    const game = async (starts: string, a = aces, b = bolts) =>
      (
        await db.pool.query<{ id: string }>(
          `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side, court_key, starts)
           values ($1, $2, '2026-12-05', $3, $4, 't', 'a', $5, $6) returning id::text`,
          [prog, div, a, b, `o${gym}-${court}`, starts],
        )
      ).rows[0].id;
    const [g1, g2] = [await game("09:00"), await game("10:00", aces, cats)];
    const ref = (m: string, pos: number, who: string, response: string | null) =>
      db.pool.query("insert into game_officials (matchup_id, position, officials_org, coach_id, assigned_by, response) values ($1, $2, 'refs', $3, 't', $4)", [m, pos, who, response]);
    await ref(g1, 1, "5550501", "yes");
    await ref(g2, 1, "5550501", null);
    await ref(g1, 2, "5550502", null);
    await ref(g2, 2, "5550502", "no"); // can't make it: not owed

    // Only the League's Directors of Events set it; bad amounts refused.
    expect(await setOfficialPay(deps, sam, prog, { Certified: "30" })).toMatchObject({ ok: false });
    expect(await setOfficialPay(deps, dee, prog, { Certified: "=1" })).toMatchObject({ ok: false });
    // No rates yet: games show without a rate.
    let list = await hostOfficials(db.pool, [g1, g2]);
    expect(list.map((o) => [o.name, o.owed, o.unpriced])).toEqual([["Ann Ref", 0, 2], ["Bo Whistle", 0, 1]]);

    expect(await setOfficialPay(deps, dee, prog, { Certified: "30", Experienced: "25", Student: "17.50" })).toEqual({ ok: true });
    expect(await officialPay(db.pool, dee, prog)).toMatchObject({ ok: true, rates: { Certified: 3000, Experienced: 2500, Student: 1750 }, setBy: "Dee X" });
    list = await hostOfficials(db.pool, [g1, g2]);
    expect(list[0]).toMatchObject({ name: "Ann Ref", level: "Certified", cell: "4235550501", email: "ann@example.com", owed: 6000, unpriced: 0 });
    expect(list[0].games.map((x) => [x.matchupId, x.response])).toEqual([[g1, "yes"], [g2, null]]);
    expect(list[1]).toMatchObject({ name: "Bo Whistle", level: "Student", owed: 1750, unpriced: 0 });

    // A blank rate clears it.
    expect(await setOfficialPay(deps, dee, prog, { Certified: "30", Experienced: "", Student: "" })).toEqual({ ok: true });
    expect(await officialPay(db.pool, dee, prog)).toMatchObject({ rates: { Certified: 3000, Experienced: null, Student: null } });
  }, 120_000);
});
