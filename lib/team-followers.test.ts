import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { followerCounts, parseFollowReport, recordFollows, teamFollowers } from "./team-followers";
import { createTestDb } from "./testing/db";

const NOW = new Date("2026-12-20T15:00:00Z");
const DEV1 = "11111111-1111-4111-8111-111111111111";
const DEV2 = "22222222-2222-4222-8222-222222222222";
const DEV3 = "33333333-3333-4333-8333-333333333333";

describe("team followers", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const q = async (sql: string, p: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, p)).rows;

  it("only a device id and team ids are accepted", () => {
    expect(parseFollowReport({ device: DEV1, teams: ["1", "2", "2"] })).toEqual({ device: DEV1, teams: ["1", "2"] });
    expect(parseFollowReport({ device: "short", teams: [] })).toBeNull();
    expect(parseFollowReport({ device: DEV1, teams: ["=1+1"] })).toBeNull();
    expect(parseFollowReport({ device: DEV1, teams: Array.from({ length: 31 }, (_, i) => String(i + 1)) })).toBeNull();
    expect(parseFollowReport(null)).toBeNull();
  });

  it("each device counts once per team: staff and families from the login, followers from the device; old devices and dropped teams stop counting", async () => {
    await q("insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Al', 'Coach', '4235550001'), ('5550002', 'Bo', 'Other', '4235550002')");
    const prog = (await q("insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'W', '2026-12-05', '2027-02-28', '2026-10-01', '2027-01-31', 't', 't') returning id::text"))[0].id;
    const div = (await q("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 5, 5) returning id::text", [prog]))[0].id;
    const g = (await q("insert into scenic_grade_groups (division_id, grade, level) values ($1, 5, 'REC') returning id::text", [div]))[0].id;
    const pool = (await q("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [g]))[0].id;
    const team = async (name: string, coach: string) => {
      const id = (await q("insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, created_by, updated_by) values ($1, 'Boys', 5, 5, 'REC', $2, $2, 't', 't') returning id::text", [name, coach]))[0].id;
      await q("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) values ($1, $2, $3, 't')", [prog, id, pool]);
      return id;
    };
    const aces = await team("5B Aces", "5550001");
    const bolts = await team("5B Bolts", "5550002");
    const dev = await team("5B Test (DEV)", "5550002");

    // The coach's phone (logged in) follows Bolts too: staff on Aces, a follower of Bolts.
    await recordFollows(db.pool, { device: DEV1, teams: [bolts], coachId: "5550001" }, NOW);
    // Two phones following Aces with no login; one also follows a DEV team (never counted) and a team that doesn't exist.
    await recordFollows(db.pool, { device: DEV2, teams: [aces, dev, "999999"], coachId: null }, NOW);
    await recordFollows(db.pool, { device: DEV3, teams: [aces], coachId: null }, NOW);
    // Reporting again doesn't count twice.
    await recordFollows(db.pool, { device: DEV3, teams: [aces], coachId: null }, NOW);
    expect(await followerCounts(db.pool, [aces, bolts, dev], NOW)).toEqual({
      [aces]: { total: 3, staff: 1, family: 0, follow: 2 },
      [bolts]: { total: 1, staff: 0, family: 0, follow: 1 },
    });
    expect(await teamFollowers(db.pool, [aces], NOW)).toEqual({ total: 3, staff: 1, family: 0, follow: 2 });

    // Unfollowing drops the team; the stored id isn't the device's own.
    await recordFollows(db.pool, { device: DEV3, teams: [], coachId: null }, NOW);
    expect((await followerCounts(db.pool, [aces], NOW))[aces].total).toBe(2);
    expect(await q("select device as id from team_followers where device = $1", [DEV2])).toEqual([]);

    // A device not seen for 60 days stops counting.
    const later = new Date(NOW.getTime() + 61 * 86_400_000);
    await recordFollows(db.pool, { device: DEV2, teams: [aces], coachId: null }, later);
    expect(await followerCounts(db.pool, [aces], later)).toEqual({ [aces]: { total: 1, staff: 0, family: 0, follow: 1 } });
  });
});
