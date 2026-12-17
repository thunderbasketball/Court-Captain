import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "./testing/db";
import { quietNow, runPushReminders } from "./push-reminders";
import { savePushDevice } from "./push";

const TOKEN = "ExponentPushToken[cccccccccccccccccccccc]";

describe("phone reminders", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  const sent: { title: string; body: string }[] = [];
  const fetch = async (_u: string, init: { body: string }) => {
    const msgs = JSON.parse(init.body) as { title: string; body: string }[];
    sent.push(...msgs);
    return { ok: true, json: async () => ({ data: msgs.map(() => ({ status: "ok" })) }) };
  };
  let confirm: { days: string[]; teams: string[]; change: boolean; unseen: string[] } | null = null;
  let rate: { count: number; lastDay: string } | null = null;
  let now = new Date("2026-12-16T15:00:00Z"); // Wed 10:00 AM Eastern
  const run = () => runPushReminders({ pool: db.pool, now: () => now, fetch, confirmDue: async () => confirm, rateDue: async () => rate });

  beforeAll(async () => {
    db = await createTestDb();
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('7710001', 'Cy', 'Coach', '4235557101')");
    await savePushDevice(db.pool, { token: TOKEN, platform: "ios", coachId: "7710001" }, now);
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  beforeEach(() => {
    sent.length = 0;
  });

  it("quiet from 9 PM to 8 AM Eastern", () => {
    expect(quietNow(new Date("2026-12-17T02:30:00Z"))).toBe(true); // 9:30 PM
    expect(quietNow(new Date("2026-12-17T12:30:00Z"))).toBe(true); // 7:30 AM
    expect(quietNow(new Date("2026-12-17T13:30:00Z"))).toBe(false); // 8:30 AM
  });

  it("confirm once, again after 24 hours, once when a game changes; rate once per Game Day; never at night", async () => {
    confirm = { days: ["2026-12-19"], teams: ["5B Cats"], change: false, unseen: ["1:a"] };
    expect(await run()).toEqual({ sent: 1 });
    expect(sent[0]).toMatchObject({ title: "Confirm your games", body: "5B Cats: Saturday, Dec 19. Tap to confirm." });
    expect(await run()).toEqual({ sent: 0 }); // not twice

    now = new Date("2026-12-17T15:30:00Z"); // 24½ hours later, still not confirmed
    expect(await run()).toEqual({ sent: 1 });
    expect(sent.at(-1)).toMatchObject({ title: "Still to confirm" });
    expect(await run()).toEqual({ sent: 0 });

    confirm = { days: ["2026-12-19"], teams: ["5B Cats"], change: true, unseen: ["1:b"] }; // a game moved after confirming
    expect(await run()).toEqual({ sent: 1 });
    expect(sent.at(-1)).toMatchObject({ title: "A game changed" });
    expect(await run()).toEqual({ sent: 0 });

    confirm = null;
    rate = { count: 2, lastDay: "2026-12-19" };
    now = new Date("2026-12-20T03:00:00Z"); // Sat 10 PM: quiet
    expect(await run()).toEqual({ sent: 0 });
    now = new Date("2026-12-20T13:05:00Z"); // Sun 8:05 AM
    expect(await run()).toEqual({ sent: 1 });
    expect(sent.at(-1)).toMatchObject({ title: "Rate the officiating", body: "2 games to rate (1 to 5, anonymous). Tap to rate." });
    expect(await run()).toEqual({ sent: 0 });
  });
});
