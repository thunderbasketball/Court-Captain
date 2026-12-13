import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { deviceRate, gamesToRate, rateOfficiating, rateStamp, ratingsReport } from "./official-ratings";
import { createTestDb, grant } from "./testing/db";
import { unratedTeams } from "./official-review";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const dee = person("9913694", "Dee"); // CourtCaptain Owner
const sam = person("5550402", "Sam"); // Head Coach of 5B Aces

describe("officiating ratings", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("a Head Coach rates each played game once, anonymously; only CourtCaptain's Owners see them", async () => {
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
    await db.pool.query("update scenic_teams set coach_id = '5550402' where id = $1", [aces]);
    await db.pool.query("insert into scenic_published_schedules (program_id, day, level, published_by, published_at) values ($1, '2026-12-05', 'COMP', 't', now())", [prog]);
    await db.pool.query("insert into game_officials (matchup_id, position, officials_org, coach_id, assigned_by) values ($1, 1, 'refs', '5550501', 't')", [g1]);
    await db.pool.query("insert into platform_admins (coach_id, role, granted_by) values ('9913694', 'Owner', 't')");
    const at = (iso: string) => ({ pool: db.pool, now: () => new Date(iso) });

    // 9:40 AM Eastern: the 9:00 game isn't 45 minutes in yet; 10:40 AM: it is (the 10:00 game not yet).
    expect(await gamesToRate(db.pool, sam, new Date("2026-12-05T14:40:00Z"))).toBeNull();
    const list = (await gamesToRate(db.pool, sam, new Date("2026-12-05T15:40:00Z")))!;
    expect(list.map((g) => [g.id, g.team, g.opponent])).toEqual([[g1, "5B Aces", "5B Bolts"]]);
    expect(JSON.stringify(list)).not.toContain("Ann"); // no officials' names for coaches
    // Not missed (Dec 12): the quick check on a page left open, and a device's or public page's ask.
    expect(await rateStamp(db.pool, sam, new Date("2026-12-05T14:40:00Z"))).toBe("none");
    expect(await rateStamp(db.pool, sam, new Date("2026-12-05T15:40:00Z"))).toBe(g1);
    expect(await rateStamp(db.pool, { ...sam, actingBy: { coachId: "9913694", name: "Dee X" } }, new Date("2026-12-05T15:40:00Z"))).toBe("none");
    expect(await deviceRate(db.pool, "5550402", new Date("2026-12-05T14:40:00Z"))).toBeNull();
    expect(await deviceRate(db.pool, "5550402", new Date("2026-12-05T15:40:00Z"))).toEqual({ first: "Sam", login: "/login", count: 1 });
    expect(await deviceRate(db.pool, "5550501", new Date("2026-12-05T15:40:00Z"))).toBeNull(); // not a Head Coach

    expect(await rateOfficiating(at("2026-12-05T15:40:00Z"), sam, [{ id: g1, rating: 6 }])).toMatchObject({ ok: false });
    expect(await rateOfficiating(at("2026-12-05T15:40:00Z"), sam, [{ id: g2, rating: 2 }])).toEqual({ ok: true }); // not asked yet: ignored
    expect(await rateOfficiating(at("2026-12-05T15:40:00Z"), sam, [{ id: g1, rating: 4 }])).toEqual({ ok: true });
    // Later the 10:00 game is asked; a forfeit never is.
    await db.pool.query("update scenic_matchups set forfeit = 'b' where id = $1", [g2]);
    expect(await gamesToRate(db.pool, sam, new Date("2026-12-05T20:00:00Z"))).toBeNull();

    expect(await ratingsReport(db.pool, sam)).toBeNull();
    const r = (await ratingsReport(db.pool, dee))!;
    expect(r).toMatchObject({ count: 1, average: 4, officials: [{ name: "Ann Ref", count: 1, average: 4 }] });
    expect(r.games[0]).toMatchObject({ game: "5B Aces vs 5B Bolts", ratings: [4], officials: ["Ann Ref"] });
    expect(r.coaches).toMatchObject([{ name: "Sam X", team: "5B Aces", count: 1, average: 4 }]);
    // Only Earl sees them (another CourtCaptain Owner doesn't).
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550777', 'Pat', 'X', '4235550777')");
    await db.pool.query("insert into platform_admins (coach_id, role, granted_by) values ('5550777', 'Owner', 't')");
    expect(await ratingsReport(db.pool, person("5550777", "Pat"))).toBeNull();
    // Teams not rated yet (Earl only): the Aces rated the 9:00 game; the Bolts (no Head Coach) haven't; a forfeit isn't asked.
    const evening = new Date("2026-12-05T20:00:00Z");
    expect(await unratedTeams(db.pool, sam, evening)).toBeNull();
    expect(await unratedTeams(db.pool, dee, evening)).toEqual([{ team: "5B Bolts", org: "Solo", coach: null, cell: null, days: ["2026-12-05"] }]);
    void cats;
  }, 120_000);
});
