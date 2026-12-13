import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { swapOpponent, swapOptions } from "./matchup-swap";
import { setDayPublished } from "./public-league";
import { placeGame } from "./scenic-grid";
import { createDayMatchups } from "./scenic-matchups";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const dee = person("9913694", "Dee"); // Scenic City Admin and Scheduler
const bo = person("5550003", "Bo"); // not a Scheduler

describe("swap a team into another game, published or not (Earl, Dec 13)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const now = new Date("2026-11-24T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });
  const D1 = "2026-12-05";
  const q = async <T extends object = { id: string }>(sql: string, p: unknown[] = []) => (await db.pool.query<T>(sql, p)).rows;

  it("keeps the game, trades the opponents, marks the best, and lets any be picked", async () => {
    await q("insert into users (coach_id, first_name, last_name, cell) values ('9913694', 'Dee', 'X', '4239913694'), ('5550003', 'Bo', 'X', '4235550003')");
    await grant(db.pool, "9913694 scenic-city Director", "9913694 scenic-city Admin", "5550003 scenic-city Director");
    await q("insert into director_areas (coach_id, org, area, granted_by) values ('9913694', 'scenic-city', 'scheduling', 't')");
    const prog = (
      await q(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't') returning id::text`,
      )
    )[0].id;
    await q("insert into scenic_program_options (program_id, kind, fee_cents) values ($1, 'all_season', 0)", [prog]);
    await q("insert into game_days (day, created_by) values ($1, 't')", [D1]);
    await q("insert into program_game_days (program_id, game_day_id, kind, added_by) select $1, id, 'game', 't' from game_days", [prog]);
    const div = (await q("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 5, 5) returning id::text", [prog]))[0].id;
    const grp = (await q("insert into scenic_grade_groups (division_id, grade, level) values ($1, 5, 'REC') returning id::text", [div]))[0].id;
    const pool = (await q("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [grp]))[0].id;
    const t: Record<string, string> = {};
    for (const [n, club] of [
      ["Aces", "One"],
      ["Bolts", "Two"],
      ["Cats", "Three"],
      ["Dogs", "Four"],
    ]) {
      const partner = (await q("insert into partners (name, kind, hosts_games, registers_teams, approved, created_by) values ($1, 'School', true, true, true, 't') returning id::text", [club]))[0].id;
      t[n] = (
        await q(`insert into scenic_teams (name, gender, grade_low, grade, level, partner_id, created_by, updated_by) values ($1, 'Boys', 5, 5, 'REC', $2, 't', 't') returning id::text`, [n, partner])
      )[0].id;
      await q("insert into scenic_registrations (program_id, team_id, pool_id, registered_by, all_season) values ($1, $2, $3, 't', true)", [prog, t[n], pool]);
    }
    const partner = (await q("select id::text from partners where name = 'One'"))[0].id;
    const gym = (await q("insert into partner_gyms (partner_id, name, created_by) values ($1, 'Gym', 't') returning id::text", [partner]))[0].id;
    const court = (await q("insert into partner_courts (gym_id, name, created_by) values ($1, 'Court 1', 't') returning id::text", [gym]))[0].id;
    await q("insert into court_hours (court_id, game_day_id, starts, ends, set_by) select $1, id, '09:00', '13:00', 't' from game_days", [court]);
    // Fix the pairs: Aces vs Bolts at 9:00, Cats vs Dogs at 10:00 (whatever Create made).
    expect(await createDayMatchups(deps(), dee, D1, prog)).toMatchObject({ ok: true, created: 2 });
    const [g1, g2] = (await q("select id::text from scenic_matchups order by id")).map((x) => x.id);
    await q("update scenic_matchups set team_a = $2, team_b = $3, home_side = 'a' where id = $1", [g1, t.Aces, t.Bolts]);
    await q("update scenic_matchups set team_a = $2, team_b = $3, home_side = 'a' where id = $1", [g2, t.Cats, t.Dogs]);
    expect(await placeGame(deps(), dee, g1, { court, starts: "09:00" })).toMatchObject({ ok: true });
    expect(await placeGame(deps(), dee, g2, { court, starts: "10:00" })).toMatchObject({ ok: true });
    // Power Indexes: Aces strong, Bolts weak, Cats strong, Dogs weak; so Aces vs Cats (and Bolts vs Dogs) is fairer.
    for (const [n, pi] of [
      ["Aces", 650],
      ["Bolts", 350],
      ["Cats", 640],
      ["Dogs", 360],
    ] as const)
      await q("insert into scenic_pi (program_id, team_id, pi, wins, losses, games, updated_at) values ($1, $2, $3, 0, 0, 1, now())", [prog, t[n], pi]);

    // Not published yet: Swap works too (Earl, Dec 13). Not a Scheduler: refused.
    const before = await swapOptions(deps(), dee, g1, t.Bolts);
    if (!before.ok) throw new Error(before.message);
    expect(before.view.options.map((o) => o.team)).toEqual(["Cats", "Dogs"]);
    expect(before.view.options.flatMap((o) => o.notes)).not.toContain("Its game isn't published");
    expect(await setDayPublished(deps(), dee, prog, D1, "REC", true)).toEqual({ ok: true });
    expect(await swapOptions(deps(), bo, g1, t.Bolts)).toMatchObject({ ok: false });
    expect(await swapOptions(deps(), dee, g1, "999")).toMatchObject({ ok: false });

    // Swap tapped on Bolts: Bolts is the team that moves (Aces keeps the game).
    const r = await swapOptions(deps(), dee, g1, t.Bolts);
    if (!r.ok) throw new Error(r.message);
    expect(r.view).toMatchObject({ team: "Bolts", opponent: "Aces", odds: { fairness: "mismatch" } });
    // Cats (fair for both games) is best; Dogs (another mismatch) is listed too, not marked.
    expect(r.view.options.map((o) => [o.team, o.best])).toEqual([
      ["Cats", true],
      ["Dogs", false],
    ]);
    expect(r.view.options[0]).toMatchObject({ otherGame: "Aces vs Cats", odds: { fairness: "even" }, otherOdds: { fairness: "even" }, starts: "10:00" });

    // Any can be picked: Dogs. Bolts moves into Dogs' place at 10:00 (vs Cats); Dogs plays Aces at 9:00.
    expect(await swapOpponent(deps(), bo, g1, t.Bolts, g2, t.Dogs)).toMatchObject({ ok: false });
    expect(await swapOpponent(deps(), dee, g1, t.Bolts, g2, t.Dogs)).toMatchObject({ ok: true, team: "Bolts", into: "Dogs", opponent: "Cats", keeper: "Aces", warnings: [] });
    const after = await q<{ id: string; a: string; b: string; starts: string; home: string; by: string }>(
      "select id::text, team_a::text as a, team_b::text as b, to_char(starts, 'HH24:MI') as starts, home_side as home, swapped_by as by from scenic_matchups order by id",
    );
    expect(after).toEqual([
      { id: g1, a: t.Aces, b: t.Dogs, starts: "09:00", home: "a", by: "Dee X" },
      { id: g2, a: t.Bolts, b: t.Cats, starts: "10:00", home: "b", by: "Dee X" }, // kept in order; Cats still home
    ]);
    // A stale pick (those games changed) is refused.
    expect(await swapOpponent(deps(), dee, g1, t.Bolts, g2, t.Dogs)).toMatchObject({ ok: false });
  });
});
