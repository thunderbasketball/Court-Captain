import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/db";
import { mapCounts, mapPins, staticMapUrl, townKey } from "./tryout-map";

// The tryout interest map (Earl, Dec 26): pins on home towns only, Boys blue and Girls pink; no names reach Google.
describe("tryout interest map", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let program: string;
  const asked: string[] = [];
  const fakeGoogle = (async (_url: string, init?: RequestInit) => {
    const town = JSON.parse(String(init?.body)).textQuery as string;
    asked.push(town);
    const spot: Record<string, [number, number]> = { "chattanooga, tn": [35.04, -85.31], "dalton, ga": [34.77, -84.97] };
    const p = spot[town];
    return new Response(JSON.stringify({ places: p ? [{ location: { latitude: p[0], longitude: p[1] } }] : [] }), { status: 200 });
  }) as typeof fetch;

  beforeAll(async () => {
    db = await createTestDb();
  });
  afterAll(async () => db?.drop());
  beforeEach(async () => {
    await db.reset();
    asked.length = 0;
    process.env.GOOGLE_PLACES_API_KEY = "test-key";
    program = (await db.pool.query<{ id: string }>("insert into player_programs (org, name, reg_opens, created_by, tryouts) values ('thunder', 'Spring 2027', '2026-12-01', 'x', true) returning id::text")).rows[0].id;
    const kids: [string, string, string, string][] = [
      ["Ava", "Girls", "Chattanooga", "TN"],
      ["Mia", "Girls", "chattanooga", "TN"],
      ["Max", "Boys", "Chattanooga", "TN"],
      ["Leo", "Boys", "Dalton", "GA"],
      ["Zed", "Boys", "Nowhere", "TN"],
    ];
    for (const [first, gender, city, state] of kids)
      await db.pool.query(
        `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email, coach_interest, city, state)
         values ($1, $2, 'Test', $3, '4', '2016-01-01', 'School', 'Parent', '4235550101', 'p@example.com', 'none', $4, $5)`,
        [program, first, gender, city, state],
      );
  });

  it("groups by town and gender, finds each town once, and keeps only the town", async () => {
    const pins = await mapPins(db.pool, program, fakeGoogle);
    expect(pins.sort((a, b) => a.lat - b.lat || a.gender.localeCompare(b.gender))).toEqual([
      { lat: 34.77, lng: -84.97, gender: "Boys", count: 1 },
      { lat: 35.04, lng: -85.31, gender: "Boys", count: 1 },
      { lat: 35.04, lng: -85.31, gender: "Girls", count: 2 },
    ]);
    expect(asked.sort()).toEqual(["chattanooga, tn", "dalton, ga", "nowhere, tn"]); // only towns are sent
    await mapPins(db.pool, program, fakeGoogle);
    expect(asked).toHaveLength(3); // kept: not asked again, even the town Google didn't find
    expect(await mapCounts(db.pool, program)).toEqual({ boys: 3, girls: 2, towns: 3, week: 5 }); // week: all 5 registered just now
    // Registered more than 7 days ago: not in "this week".
    expect((await mapCounts(db.pool, program, new Date(Date.now() + 8 * 86_400_000))).week).toBe(0);
  });

  it("leaves out withdrawn players", async () => {
    await db.pool.query("update tryout_signups set withdrawn_at = now() where first_name in ('Ava', 'Mia')");
    const pins = await mapPins(db.pool, program, fakeGoogle);
    expect(pins.some((p) => p.gender === "Girls")).toBe(false);
  });

  it("draws Boys blue and Girls pink, one pin per town, no counts, on a square the pins fill", () => {
    const url = new URL(
      staticMapUrl(
        [
          { lat: 35.04, lng: -85.31, gender: "Girls", count: 2 },
          { lat: 35.04, lng: -85.31, gender: "Boys", count: 12 },
          { lat: 34.77, lng: -84.97, gender: "Boys", count: 1 },
        ],
        "k",
      ),
    );
    const markers = url.searchParams.getAll("markers");
    expect(markers[0]).toBe("color:0xec4899|35.0400,-85.2900");
    expect(markers[1]).toBe("color:0x2563eb|35.0400,-85.3300");
    // Square, at the closest zoom where the pins fit; the side set by them (north to south here).
    const [w, h] = url.searchParams.get("size")!.split("x").map(Number);
    expect(w).toBe(h);
    expect(w).toBeGreaterThan(200);
    expect(w).toBeLessThanOrEqual(640);
    expect(url.searchParams.get("zoom")).toBe("11"); // Chattanooga to Dalton fits at 11
    // One town: its area.
    const one = new URL(staticMapUrl([{ lat: 35.04, lng: -85.31, gender: "Boys", count: 1 }], "k"));
    expect([one.searchParams.get("zoom"), one.searchParams.get("size")]).toEqual(["10", "400x400"]);
    expect(townKey("Signal Mountain", "TN")).toBe("signal mountain, tn");
    expect(townKey("=cmd()", "TN")).toBeNull();
  });
});
