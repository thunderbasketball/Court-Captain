import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { markTransferPaid, transferDay, transfersOf } from "./registration-transfer";
import { teamRegistrations } from "./registrations-list";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const dee = person("9913694", "Dee"); // Scenic City Admin and Owner
const bo = person("5550003", "Bo"); // a Director of nothing

describe("transfer a registration to another Game Day", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const now = new Date("2026-11-29T15:00:00Z");
  const sent: Mail[] = [];
  const deps = () => ({ pool: db.pool, now: () => now, mail: async (m: Mail) => void sent.push(m), appUrl: "https://court-captain.com" });
  const [D1, D2, D3] = ["2026-12-05", "2026-12-12", "2026-12-19"];
  let prog = "";
  const t: Record<string, string> = {};
  const q = async <T extends object = { id: string }>(sql: string, p: unknown[] = []) => (await db.pool.query<T>(sql, p)).rows;
  const days = (team: string) =>
    q<{ date: string; kind: string }>(
      "select g.day::text as date, d.kind from scenic_registration_days d join game_days g on g.id = d.game_day_id where d.team_id = $1 order by 1, 2",
      [team],
    );
  const move = (team: string, from: string, to: string, games: number, who = dee) => transferDay(deps(), who, { programId: prog, teamId: team, from, to, games });

  beforeEach(async () => {
    await db.reset();
    sent.length = 0;
    await q(
      `insert into users (coach_id, first_name, last_name, cell, email) values ('9913694', 'Dee', 'X', '4239913694', 'dee@x.test'),
         ('5550003', 'Bo', 'X', '4235550003', null), ('5550010', 'Cal', 'Coach', '4235550010', 'cal@x.test')`,
    );
    await grant(db.pool, "9913694 scenic-city Owner", "9913694 scenic-city Admin", "5550003 scenic-city Director");
    prog = (
      await q(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't') returning id::text`,
      )
    )[0].id;
    await q(
      "insert into scenic_program_options (program_id, kind, fee_cents) values ($1, 'all_season', 25000), ($1, 'single_1', 4000), ($1, 'single_2', 7500), ($1, 'single_2nd', 3500)",
      [prog],
    );
    await q("insert into game_days (day, created_by) values ($1, 't'), ($2, 't'), ($3, 't')", [D1, D2, D3]);
    await q("insert into program_game_days (program_id, game_day_id, kind, added_by) select $1, id, 'game', 't' from game_days", [prog]);
    const div = (await q("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 5, 5) returning id::text", [prog]))[0].id;
    const g = (await q("insert into scenic_grade_groups (division_id, grade, level) values ($1, 5, 'COMP') returning id::text", [div]))[0].id;
    const pool = (await q("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [g]))[0].id;
    const partner = (await q("insert into partners (name, kind, hosts_games, registers_teams, approved, created_by) values ('Hixson', 'School', true, true, true, 't') returning id::text"))[0].id;
    for (const [key, paid] of [["Lightning", true], ["Storm", false], ["Hawks", true]] as const) {
      t[key] = (
        await q(
          `insert into scenic_teams (name, gender, grade_low, grade, level, partner_id, coach_id, created_by, updated_by) values ($1, 'Boys', 5, 5, 'COMP', $2, '5550010', 't', 't') returning id::text`,
          [key, partner],
        )
      )[0].id;
      await q("insert into scenic_registrations (program_id, team_id, pool_id, registered_by, all_season, paid) values ($1, $2, $3, 't', false, $4)", [prog, t[key], pool, paid]);
      await q("insert into scenic_registration_days (program_id, team_id, game_day_id, kind, registered_by) select $1, $2, id, 'single_1', 't' from game_days where day = $3", [prog, t[key], D1]);
    }
    // Dec 5: Lightning vs Storm; Hawks against TBD.
    const [a, b] = [t.Lightning, t.Storm].sort((x, y) => Number(x) - Number(y));
    await q("insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by, home_side) values ($1, $2, $3, $4, $5, 't', 'a')", [prog, div, D1, a, b]);
    await q("insert into scenic_matchups (program_id, division_id, day, team_a, team_b, created_by) values ($1, $2, $3, $4, null, 't')", [prog, div, D1, t.Hawks]);
  });

  it("moves the day, puts TBD in its place in that day's game, records it and emails the coach; same price: nothing owed", async () => {
    const r = await move(t.Lightning, D1, D2, 1);
    expect(r).toMatchObject({ ok: true, tbd: 1, emailed: ["cal@x.test"] });
    expect(await days(t.Lightning)).toEqual([{ date: D2, kind: "single_1" }]);
    const game = await q<{ a: string; b: string | null }>("select team_a::text as a, team_b::text as b from scenic_matchups where day = $1 and $2 in (team_a, team_b)", [D1, t.Storm]);
    expect(game).toEqual([{ a: t.Storm, b: null }]); // Storm keeps its game, against TBD
    const [x] = await transfersOf(db.pool, prog, t.Lightning);
    expect(x).toMatchObject({ from: D1, to: D2, fromGames: 1, toGames: 1, fromCents: 4000, toCents: 4000, owedCents: 0, by: "Dee X" });
    expect(sent[0]).toMatchObject({ to: "cal@x.test", cc: ["dee@x.test"], subject: "Scenic City Basketball: Lightning moved to Sat, Dec 12" });
    expect(sent[0].text).toContain("Cancelled: Sat, Dec 5 (1 game, $40)");
    expect(sent[0].text).toContain("nothing more to pay");
    // The Registrations list: the transfer in its activity, and Transfer offered for its Dec 12 day.
    const row = (await teamRegistrations({ pool: db.pool, now: () => now }, dee))!.rows.find((x) => x.teamId === t.Lightning)!;
    expect(row.transfers.map((x) => `${x.from}>${x.to}`)).toEqual([`${D1}>${D2}`]);
    expect(row.activity.map((a) => a.what)).toContain("Transferred: Dec 5 → Dec 12 (1 game)");
    expect(row.move).toMatchObject({ allSeason: false, days: [{ date: D2, kinds: ["single_1"] }], gameDates: [D1, D2, D3] });
  });

  it("costs more and was paid: an invoice for the difference, marked paid by an Owner", async () => {
    const r = await move(t.Hawks, D1, D3, 2);
    expect(r).toMatchObject({ ok: true, tbd: 1 });
    expect(await days(t.Hawks)).toEqual([{ date: D3, kind: "single_2" }]);
    expect((await q("select 1 from scenic_matchups where team_a = $1", [t.Hawks])).length).toBe(0); // its game against TBD goes
    const [x] = await transfersOf(db.pool, prog, t.Hawks);
    expect(x.owedCents).toBe(3500);
    expect(sent[0].subject).toBe(`Scenic City Basketball invoice T${x.id}: Hawks moved to Sat, Dec 19 · $35 due`);
    expect(sent[0].text).toContain("Amount due: $35");
    expect(await markTransferPaid(deps(), bo, x.id, true)).toMatchObject({ ok: false });
    expect(await markTransferPaid(deps(), dee, x.id, true)).toEqual({ ok: true });
    expect((await transfersOf(db.pool, prog, t.Hawks))[0]).toMatchObject({ paidBy: "Dee X" });
    expect(await markTransferPaid(deps(), dee, x.id, true)).toMatchObject({ ok: false, message: "That invoice is already paid." });
  });

  it("costs more but wasn't paid yet: nothing separate owed (the new total applies)", async () => {
    expect(await move(t.Storm, D1, D2, 2)).toMatchObject({ ok: true });
    expect((await transfersOf(db.pool, prog, t.Storm))[0]).toMatchObject({ fromCents: 4000, toCents: 7500, owedCents: 0 });
  });

  it("moves to an earlier Game Day still to come", async () => {
    expect(await move(t.Lightning, D1, D3, 1)).toMatchObject({ ok: true });
    expect(await move(t.Lightning, D3, D2, 1)).toMatchObject({ ok: true });
    expect((await days(t.Lightning)).map((d) => d.date)).toEqual([D2]);
  });

  it("refuses: not a Director of Events, the same day, a day it already has, a day it isn't on, a scored game, a past day", async () => {
    expect(await move(t.Lightning, D1, D2, 1, bo)).toMatchObject({ ok: false });
    expect(await move(t.Lightning, D1, D1, 1)).toMatchObject({ ok: false, message: "Pick a different Game Day to move to." });
    expect(await move(t.Lightning, D2, D3, 1)).toMatchObject({ ok: false, message: "It isn't registered for Sat, Dec 12." });
    expect(await move(t.Lightning, D1, "2026-12-26", 1)).toMatchObject({ ok: false, message: "Sat, Dec 26 isn't one of this League's Game Days." });
    await q("insert into scenic_registration_days (program_id, team_id, game_day_id, kind, registered_by) select $1, $2, id, 'single_1', 't' from game_days where day = $3", [prog, t.Lightning, D2]);
    expect(await move(t.Lightning, D1, D2, 1)).toMatchObject({ ok: false, message: "It's already registered for Sat, Dec 12." });
    await q("update scenic_matchups set score_a = 20, score_b = 10 where day = $1 and team_b is not null", [D1]);
    expect(await move(t.Lightning, D1, D3, 1)).toMatchObject({ ok: false, message: "Its game on Sat, Dec 5 has a score: it can't be transferred." });
    const late = { ...deps(), now: () => new Date("2026-12-06T15:00:00Z") };
    // The day has passed and its game has no score: it may have been played.
    await q("update scenic_matchups set score_a = null, score_b = null");
    expect((await transferDay(late, dee, { programId: prog, teamId: t.Storm, from: D1, to: D2, games: 1 })) as { message: string }).toMatchObject({
      ok: false,
      message: expect.stringContaining("still on the schedule with no score"),
    });
    const later = { ...deps(), now: () => new Date("2026-12-13T15:00:00Z") };
    expect(await transferDay(later, dee, { programId: prog, teamId: t.Hawks, from: D1, to: D2, games: 1 })).toMatchObject({ ok: false, message: "Sat, Dec 12 has passed: pick a Game Day still to come." });
    expect(await days(t.Lightning)).toEqual([{ date: D1, kind: "single_1" }, { date: D2, kind: "single_1" }]); // nothing changed
    expect(sent).toEqual([]);
  });

  it("a day that has passed with no game (it sat out): offered in Registrations, and moves to a day to come", async () => {
    await q("delete from scenic_matchups where team_a = $1", [t.Hawks]);
    await q("insert into scenic_team_off (program_id, team_id, off, set_by) values ($1, $2, $3, 't')", [prog, t.Hawks, D1]);
    const late = { ...deps(), now: () => new Date("2026-12-10T15:00:00Z") };
    const rows = (await teamRegistrations({ pool: db.pool, now: late.now }, dee))!.rows;
    expect(rows.find((x) => x.teamId === t.Hawks)!.move).toMatchObject({ days: [{ date: D1, kinds: ["single_1"] }], gameDates: [D2, D3] });
    expect(rows.find((x) => x.teamId === t.Storm)!.move).toBeNull(); // it played Dec 5
    expect(await transferDay(late, dee, { programId: prog, teamId: t.Hawks, from: D1, to: D2, games: 1 })).toMatchObject({ ok: true, tbd: 0 });
    expect(await days(t.Hawks)).toEqual([{ date: D2, kind: "single_1" }]);
    expect((await transfersOf(db.pool, prog, t.Hawks))[0]).toMatchObject({ from: D1, to: D2, owedCents: 0, by: "Dee X" });
    expect(await q("select 1 from scenic_team_off where team_id = $1", [t.Hawks])).toEqual([]);
  });
});
