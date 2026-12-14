import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/db";
import { homeScreenReport, parseHomeReport, recordHomeScreen } from "./home-screen";

describe("parseHomeReport", () => {
  it("takes only our devices, kinds and events", () => {
    const ok = { device: "abcdef0123456789-xyz", kind: "iphone", event: "shown" };
    expect(parseHomeReport(ok)).toEqual(ok);
    expect(parseHomeReport({ ...ok, device: "short" })).toBeNull();
    expect(parseHomeReport({ ...ok, device: "=cmd()abcdefghijklmnop" })).toBeNull();
    expect(parseHomeReport({ ...ok, kind: "windows" })).toBeNull();
    expect(parseHomeReport({ ...ok, event: "drop table" })).toBeNull();
    expect(parseHomeReport(null)).toBeNull();
  });
});

describe("home screen tracking", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell, email) values ('5550001', 'Hank', 'Head', '4235550001', 'h@x.test')");
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });

  it("counts shown, choices and opening from the home screen", async () => {
    const at = (d: string) => new Date(`2026-12-${d}T15:00:00Z`);
    const a = "aaaaaaaaaaaaaaaa1";
    const b = "bbbbbbbbbbbbbbbb2";
    // Phone A, logged in as Hank: shown twice, Not now, then Got it, then opened from the icon (logged out keeps Hank).
    await recordHomeScreen(db.pool, { device: a, kind: "iphone", event: "shown", coachId: "5550001" }, at("10"));
    await recordHomeScreen(db.pool, { device: a, kind: "iphone", event: "not_now", coachId: "5550001" }, at("10"));
    await recordHomeScreen(db.pool, { device: a, kind: "iphone", event: "shown", coachId: null }, at("11"));
    await recordHomeScreen(db.pool, { device: a, kind: "iphone", event: "got_it", coachId: null }, at("11"));
    await recordHomeScreen(db.pool, { device: a, kind: "iphone", event: "app", coachId: null }, at("12"));
    // Phone B, nobody logged in: shown, Not now.
    await recordHomeScreen(db.pool, { device: b, kind: "android", event: "shown", coachId: null }, at("01"));
    await recordHomeScreen(db.pool, { device: b, kind: "android", event: "not_now", coachId: null }, at("01"));

    const row = (await db.pool.query("select coach_id, shown_count, choice, app_first from home_screen_devices where device_id = $1", [a])).rows[0];
    expect(row).toMatchObject({ coach_id: "5550001", shown_count: 2, choice: "got_it" });
    expect(row.app_first).not.toBeNull();

    const r = await homeScreenReport(db.pool, at("13"));
    expect(r).toMatchObject({ devices: 2, shown: 2, gotIt: 1, notNow: 1, installed: 0, usingApp: 1, appWeek: 1 });
    expect(r.byKind).toEqual([
      { kind: "android", devices: 1, usingApp: 0 },
      { kind: "iphone", devices: 1, usingApp: 1 },
    ]);
    expect(r.people).toMatchObject([{ name: "Hank Head", devices: 1, app: true, choice: "got_it" }]);
    // Opened from the home screen over a week ago: still using it, not this week.
    expect((await homeScreenReport(db.pool, at("25"))).appWeek).toBe(0);
  });
});
