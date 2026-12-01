import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformVisits } from "./platform-visits";
import { createTestDb } from "./testing/db";

describe("CourtCaptain visits trend", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("every organization's visits together: Last 24 Hrs per hour, Last 7 Days per day, Last 12 Weeks per week (Eastern); staff only", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Ann', 'Staff', '4235550001'),
         ('5550002', 'Bo', 'B', '4235550002'), ('5550003', 'Cy', 'C', '4235550003');
       insert into platform_admins (coach_id, granted_by) values ('5550001', 'test')`,
    );
    // Now: Tue Dec 1, 2026, 10:30 AM Eastern (15:30 UTC). This week started Mon Nov 30.
    const now = new Date("2026-12-01T15:30:00Z");
    await db.pool.query(
      `insert into site_visits (org, hour, coach_id, views) values
         ('thunder',     '2026-12-01T15:00:00Z', '5550002', 3), -- this hour
         ('scenic-city', '2026-12-01T15:00:00Z', '5550003', 1),
         ('thunder',     '2026-11-30T17:00:00Z', '5550002', 2), -- yesterday, within 24 hours
         ('thunder',     '2026-11-30T04:00:00Z', '5550002', 5), -- Sun Nov 29, 11 PM Eastern: last week
         ('thunder',     '2026-09-14T16:00:00Z', '5550003', 7), -- Mon Sep 14: the first of the 12 weeks
         ('thunder',     '2026-09-13T16:00:00Z', '5550003', 9)  -- before that: not counted`,
    );
    const deps = { pool: db.pool, now: () => now };
    expect(await platformVisits(deps, { coachId: "5550002" })).toBeNull();
    const v = (await platformVisits(deps, { coachId: "5550001" }))!;

    expect([v.day.views, v.day.people, v.day.orgs, v.day.buckets.length]).toEqual([6, 2, 2, 24]);
    expect(v.day.buckets.at(-1)).toEqual({ start: "2026-12-01T10:00", n: 4 });
    expect(v.day.buckets[0].start).toBe("2026-11-30T11:00");

    expect(v.week.buckets.map((b) => `${b.start.slice(5, 10)} ${b.n}`)).toEqual(["11-25 0", "11-26 0", "11-27 0", "11-28 0", "11-29 5", "11-30 2", "12-01 4"]);
    expect([v.week.views, v.week.people]).toEqual([11, 2]);

    expect(v.weeks.buckets).toHaveLength(12);
    expect(v.weeks.buckets[0]).toEqual({ start: "2026-09-14T00:00", n: 7 });
    expect(v.weeks.buckets.at(-2)).toEqual({ start: "2026-11-23T00:00", n: 5 });
    expect(v.weeks.buckets.at(-1)).toEqual({ start: "2026-11-30T00:00", n: 6 });
    expect(v.weeks.views).toBe(18);
  }, 60_000);
});
