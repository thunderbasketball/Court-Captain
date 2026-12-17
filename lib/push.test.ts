import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/db";
import { forgetPushDevice, parsePushReport, pushPhones, savePushDevice, sendPush } from "./push";

const A = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]";
const B = "ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]";
const now = new Date("2026-12-16T18:00:00Z");

describe("phone app notifications", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('7700001', 'Ann', 'A', '4235557001'), ('7700002', 'Bo', 'B', '4235557002')",
    );
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });

  it("checks what a phone sends", () => {
    expect(parsePushReport({ token: A, platform: "ios" })).toEqual({ token: A, platform: "ios" });
    expect(parsePushReport({ token: null, platform: "android" })).toEqual({ token: null, platform: "android" });
    expect(parsePushReport({ token: "nope", platform: "ios" })).toBeNull();
    expect(parsePushReport({ token: A, platform: "windows" })).toBeNull();
    expect(parsePushReport("x")).toBeNull();
  });

  it("keeps each phone for whoever is logged in, sends to all their phones, drops removed apps and logged-out phones", async () => {
    await savePushDevice(db.pool, { token: A, platform: "ios", coachId: "7700001" }, now);
    await savePushDevice(db.pool, { token: B, platform: "android", coachId: "7700002" }, now);
    await savePushDevice(db.pool, { token: B, platform: "android", coachId: "7700001" }, now); // Bo's phone, now Ann logged in
    expect(await pushPhones(db.pool, "7700001")).toBe(2);
    expect(await pushPhones(db.pool, "7700002")).toBe(0);

    const sentBodies: unknown[] = [];
    const fake = async (_u: string, init: { body: string }) => {
      const msgs = JSON.parse(init.body) as { to: string }[];
      sentBodies.push(...msgs);
      return { ok: true, json: async () => ({ data: msgs.map((m) => (m.to === B ? { status: "error", details: { error: "DeviceNotRegistered" } } : { status: "ok" })) }) };
    };
    const r = await sendPush({ pool: db.pool, fetch: fake }, ["7700001", "7700001"], { title: "Confirm", body: "Saturday's games", url: "https://evil.example/x" });
    expect(r).toEqual({ sent: 1, dropped: 1 });
    expect(sentBodies).toHaveLength(2);
    expect(sentBodies[0]).toMatchObject({ title: "Confirm", data: { url: "/" } }); // only a page of the website
    expect(await pushPhones(db.pool, "7700001")).toBe(1); // the removed app is gone

    await forgetPushDevice(db.pool, A);
    expect(await pushPhones(db.pool, "7700001")).toBe(0);
    expect(await sendPush({ pool: db.pool, fetch: fake }, ["7700001"], { title: "x", body: "y" })).toEqual({ sent: 0, dropped: 0 });
  });
});
