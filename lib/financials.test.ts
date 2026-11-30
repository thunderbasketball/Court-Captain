import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { financials } from "./financials";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const dee = person("9913694", "Dee"); // Scenic City Owner
const bo = person("5550003", "Bo"); // a Director

describe("Financials: every transaction in one list", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const now = new Date("2026-11-29T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now, stripe: null });
  const q = async <T extends object = { id: string }>(sql: string, p: unknown[] = []) => (await db.pool.query<T>(sql, p)).rows;
  const t: Record<string, string> = {};

  beforeEach(async () => {
    await db.reset();
    await q("insert into users (coach_id, first_name, last_name, cell) values ('9913694', 'Dee', 'X', '4239913694'), ('5550003', 'Bo', 'X', '4235550003')");
    await grant(db.pool, "9913694 scenic-city Owner", "5550003 scenic-city Director");
    const prog = (
      await q(
        `insert into scenic_programs (org, kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('scenic-city', 'League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't') returning id::text`,
      )
    )[0].id;
    await q("insert into scenic_program_options (program_id, kind, fee_cents) values ($1, 'all_season', 25000), ($1, 'single_1', 4000), ($1, 'single_2', 7500)", [prog]);
    await q("insert into game_days (day, created_by) values ('2026-12-05', 't'), ('2026-12-12', 't')");
    await q("insert into program_game_days (program_id, game_day_id, kind, added_by) select $1, id, 'game', 't' from game_days", [prog]);
    const div = (await q("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 5, 5) returning id::text", [prog]))[0].id;
    const g = (await q("insert into scenic_grade_groups (division_id, grade, level) values ($1, 5, 'COMP') returning id::text", [div]))[0].id;
    const pool = (await q("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [g]))[0].id;
    const partner = (await q("insert into partners (name, kind, hosts_games, registers_teams, approved, created_by) values ('Hixson', 'School', true, true, true, 't') returning id::text"))[0].id;
    // Bucks: ALL Season, marked paid by Dee. Hawks: Dec 5, unpaid. Lightning: Dec 12 (moved from Dec 5 to 2 games), paid.
    for (const [key, all, paid] of [["Bucks", true, true], ["Hawks", false, false], ["Lightning", false, true]] as const) {
      t[key] = (
        await q(`insert into scenic_teams (name, gender, grade_low, grade, level, partner_id, created_by, updated_by) values ($1, 'Boys', 5, 5, 'COMP', $2, 't', 't') returning id::text`, [key, partner])
      )[0].id;
      await q(
        "insert into scenic_registrations (program_id, team_id, pool_id, registered_by, all_season, paid, paid_set_by, paid_set_at) values ($1, $2, $3, 't', $4, $5, $6, $7)",
        [prog, t[key], pool, all, paid, paid ? "Dee X" : null, paid ? "2026-11-20T15:00:00Z" : null],
      );
    }
    await q("insert into scenic_registration_days (program_id, team_id, game_day_id, kind, registered_by) select $1, $2, id, 'single_1', 't' from game_days where day = '2026-12-05'", [prog, t.Hawks]);
    await q("insert into scenic_registration_days (program_id, team_id, game_day_id, kind, registered_by) select $1, $2, id, 'single_2', 't' from game_days where day = '2026-12-12'", [prog, t.Lightning]);
    await q(
      `insert into registration_transfers (program_id, team_id, from_day, to_day, from_games, to_games, from_cents, to_cents, owed_cents, moved_by, moved_at, paid_by, paid_at)
       values ($1, $2, '2026-12-05', '2026-12-12', 1, 2, 4000, 7500, 3500, 'Dee X', '2026-11-25T15:00:00Z', 'Dee X', '2026-11-27T15:00:00Z')`,
      [prog, t.Lightning],
    );
  });

  it("Owners only; each transaction newest first with its details; totals collected and still owed", async () => {
    expect(await financials(deps(), bo, "scenic-city")).toBeNull();
    const f = (await financials(deps(), dee, "scenic-city"))!;
    expect(f.txns.map((x) => `${x.kind}:${x.title}:${x.cents}`)).toEqual([
      "transfer-paid:Lightning:3500",
      "transfer:Lightning:3500",
      "marked:Bucks:25000",
      "marked:Lightning:4000", // its first day's price: the transfer invoice is the rest
    ]);
    expect(f.txns.find((x) => x.kind === "marked" && x.title === "Bucks")!.details).toContainEqual({ label: "For", value: expect.stringContaining("ALL Season") });
    expect(f.txns.find((x) => x.kind === "transfer")).toMatchObject({ status: "Paid" });
    expect(f.totals).toEqual({ card: 0, marked: 25000 + 4000 + 3500, refunded: 0, owed: 4000, pastDue: 0 }); // Hawks' Dec 5
  }, 60_000);
});
