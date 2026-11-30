import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { coachGamesToday, confirmCheckin, gateList, myCheckin, requestCheckin } from "./coach-checkin";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string, extra: Partial<SessionUser> = {}): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false, ...extra }) as SessionUser;
const hal = person("5550001", "Hal"); // Head Coach of Magic
const ann = person("5550002", "Ann"); // Assistant Coach of Magic
const gus = person("5550003", "Gus"); // Thunder Admin: its gyms' gate
const sam = person("5550004", "Sam"); // nobody

describe("coach check-in", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const one = async (sql: string, p: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, p)).rows[0]?.id as string;
  const now = new Date("2026-12-05T14:00:00Z"); // 9 AM Eastern
  const deps = (at = now) => ({ pool: db.pool, now: () => at });

  it("a coach taps Check in for a 60-second code; any gate sees active codes, in order of arrival, and ✓ checks them in for all of today's games", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Hal', 'X', '4235550001'), ('5550002', 'Ann', 'X', '4235550002'),
         ('5550003', 'Gus', 'X', '4235550003'), ('5550004', 'Sam', 'X', '4235550004'), ('5550005', 'Pat', 'X', '4235550005')`,
    );
    await grant(db.pool, "5550003 thunder Admin");
    const prog = await one(
      "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'W', '2026-12-05', '2027-02-28', '2026-10-01', '2027-01-31', 't', 't') returning id::text",
    );
    const div = await one("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 5, 5) returning id::text", [prog]);
    const grp = await one("insert into scenic_grade_groups (division_id, grade, level) values ($1, 5, 'COMP') returning id::text", [div]);
    const pool = await one("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [grp]);
    const team = async (name: string, coach: string | null) => {
      const id = await one(
        "insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, created_by, updated_by) values ($1, 'Boys', 5, 5, 'COMP', $2, coalesce($2, '5550004'), 't', 't') returning id::text",
        [name, coach],
      );
      await db.pool.query("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) values ($1, $2, $3, 't')", [prog, id, pool]);
      return id;
    };
    const [magic, hawks, lions] = [await team("Magic", "5550001"), await team("Hawks", null), await team("Lions", null)];
    await db.pool.query(
      "insert into scenic_team_staff (team_id, role, first_name, last_name, cell, added_by, coach_id) values ($1, 'AsstCoach', 'Ann', 'X', '4235550002', 't', '5550002')",
      [magic],
    );
    const gym = await one("insert into gyms (name, org) values ('Action Church', 'thunder') returning id::text");
    const partner = await one("insert into partners (name, kind, hosts_games, registers_teams, approved, created_by) values ('Baylor', 'School', true, false, true, 't') returning id::text");
    const pgym = await one("insert into partner_gyms (partner_id, name, created_by) values ($1, 'Baylor Gym', 't') returning id::text", [partner]);
    const court = await one("insert into partner_courts (gym_id, name, created_by) values ($1, 'Court 1', 't') returning id::text", [pgym]);
    // Home team first; stored with the lower team id as team_a.
    const game = (home: string, away: string, starts: string, key: string) => {
      const [a, b] = Number(home) < Number(away) ? [home, away] : [away, home];
      return one(
        `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, home_side, starts, court_key, created_by)
         values ($1, $2, '2026-12-05', $3, $4, $5, $6, $7, 't') returning id::text`,
        [prog, div, a, b, a === home ? "a" : "b", starts, key],
      );
    };
    await game(magic, hawks, "09:00", `o${gym}`);
    await game(lions, magic, "13:00", court);

    // Not published yet: no games, nothing to check in for.
    expect(await coachGamesToday(db.pool, "5550001", now)).toEqual([]);
    expect(await requestCheckin(deps(), hal)).toMatchObject({ ok: false });
    await db.pool.query("insert into scenic_published_schedules (program_id, day, level, published_by, published_at) values ($1, '2026-12-05', 'COMP', 't', now())", [prog]);
    expect((await coachGamesToday(db.pool, "5550001", now)).map((g) => `${g.starts} ${g.gym} ${g.home} vs ${g.away} ${g.role}`)).toEqual([
      "09:00 Action Church Magic vs Hawks HeadCoach",
      "13:00 Baylor Gym Lions vs Magic HeadCoach",
    ]);
    expect(await myCheckin(db.pool, sam, now)).toBeNull();
    expect(await requestCheckin(deps(), sam)).toEqual({ ok: false, message: "You don't coach a game today." });
    expect(await requestCheckin(deps(), person("5550001", "Hal", { actingBy: { coachId: "5550003", name: "Gus" } }))).toMatchObject({ ok: false });
    expect(await myCheckin(db.pool, hal, now)).toMatchObject({ code: null });

    // Ann arrives first, then Hal; tapping again keeps the same code.
    const later = (s: number) => new Date(now.getTime() + s * 1000);
    const annIn = await requestCheckin(deps(later(30)), ann);
    const halIn = await requestCheckin(deps(later(60)), hal);
    if (!annIn.ok || !halIn.ok) throw new Error("check in");
    expect(halIn.code).toMatch(/^\d{4}$/);
    expect(await requestCheckin(deps(later(80)), hal)).toMatchObject({ ok: true, code: halIn.code, requestedAt: later(60).toISOString() });

    // The gate: only its staff; arrivals in order with their codes; nobody checked in yet.
    expect(await gateList(db.pool, sam, "thunder", now)).toBeNull();
    const list = (await gateList(db.pool, gus, "thunder", later(85)))!;
    expect(list.map((c) => `${c.name} ${c.code} ${c.games.map((g) => g.gym)} ${c.checkedInAt}`)).toEqual([
      `Ann X ${annIn.code} Action Church,Baylor Gym null`,
      `Hal X ${halIn.code} Action Church,Baylor Gym null`,
    ]);
    // ✓ checks Hal in for every game of his today (Action Church and Baylor).
    expect(await confirmCheckin(deps(later(140)), sam, "thunder", "5550001")).toMatchObject({ ok: false });
    expect(await confirmCheckin(deps(later(140)), gus, "thunder", "5550004")).toMatchObject({ ok: false, message: "That coach hasn't tapped Check in today." });
    // A code lasts 60 seconds: Hal's (from 1:00) has run out by 2:20; the gate can't use it, and tapping again gives a new one.
    expect((await gateList(db.pool, gus, "thunder", later(140)))!.find((c) => c.name === "Hal X")).toBeUndefined(); // expired: never shown
    expect(await confirmCheckin(deps(later(140)), gus, "thunder", "5550001")).toMatchObject({ ok: false, message: expect.stringContaining("expired") });
    const again2 = await requestCheckin(deps(later(130)), hal);
    expect(again2.ok && again2.requestedAt).toBe(later(60).toISOString()); // still arrived at 1:00
    expect(await confirmCheckin(deps(later(140)), gus, "thunder", "5550001")).toEqual({ ok: true });
    expect(await confirmCheckin(deps(later(200)), gus, "thunder", "5550001")).toEqual({ ok: true }); // again: the first kept
    const after = (await gateList(db.pool, gus, "thunder", later(210)))!;
    expect(after.map((c) => [c.name, c.checkedInAt, c.checkedInBy])).toEqual([["Hal X", later(140).toISOString(), "Gus X"]]); // Ann's code ran out
    expect((await myCheckin(db.pool, hal, later(210)))!.games.map((g) => `${g.gym} ${g.checkedInBy}`)).toEqual(["Action Church Gus X", "Baylor Gym Gus X"]);
    // The code is used up: hidden from the coach and the gate, never accepted again; every game is in, so no new one.
    const used = (await myCheckin(db.pool, hal, later(210)))!;
    expect([used.code, used.used]).toEqual([null, true]);
    expect((await gateList(db.pool, gus, "thunder", later(210)))!.find((c) => c.name === "Hal X")!.code).toBeNull();
    expect(await requestCheckin(deps(later(220)), hal)).toMatchObject({ ok: true, code: null });
    expect(await confirmCheckin(deps(), person("5550003", "Gus", { actingBy: { coachId: "9913694", name: "Earl" } }), "thunder", "5550002")).toMatchObject({ ok: false });

    // Another organization's gate (no games of theirs there): it sees Ann while her code is active, never Hal (all in),
    // and may check her in (early, to watch); Thunder's gate then shows her in, by that gate.
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550006', 'Pat', 'X', '4235550006')");
    await grant(db.pool, "5550006 scenic-city Admin");
    const pat = person("5550006", "Pat");
    expect((await gateList(db.pool, pat, "scenic-city", later(290)))!.map((c) => c.name)).toEqual([]); // Ann's code ran out
    const annNew = await requestCheckin(deps(later(295)), ann);
    const there = (await gateList(db.pool, pat, "scenic-city", later(300)))!;
    expect(there.map((c) => `${c.name} ${c.code}`)).toEqual([`Ann X ${annNew.ok && annNew.code}`]);
    expect(await confirmCheckin(deps(later(300)), pat, "scenic-city", "5550002")).toEqual({ ok: true });
    expect((await gateList(db.pool, gus, "thunder", later(310)))!.find((c) => c.name === "Ann X")).toMatchObject({ checkedInBy: "Pat X", code: null });
    expect((await gateList(db.pool, pat, "scenic-city", later(310)))!.map((c) => c.name)).toEqual(["Ann X"]); // checked in there
    expect((await db.pool.query("select role, checked_in_by, gate_org from coach_checkins order by id")).rows).toEqual([
      { role: "HeadCoach", checked_in_by: "Gus X", gate_org: "thunder" },
      { role: "HeadCoach", checked_in_by: "Gus X", gate_org: "thunder" },
      { role: "AsstCoach", checked_in_by: "Pat X", gate_org: "scenic-city" },
      { role: "AsstCoach", checked_in_by: "Pat X", gate_org: "scenic-city" },
    ]);
  }, 120_000);
});
