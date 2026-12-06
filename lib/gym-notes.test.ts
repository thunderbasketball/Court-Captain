import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { cleanBullet, gymNotes, noteEnds, saveGymNote, setGymBalls } from "./gym-notes";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;
const fay = person("5550501", "Fay"); // the host's Director of Facilities
const sam = person("5550502", "Sam"); // the host's Director of Scores only
const now = new Date("2026-12-05T15:00:00Z"); // 10:00 AM Eastern, Saturday

describe("gym notes: the rules", () => {
  it("cleans each bullet point and limits its length", () => {
    expect(cleanBullet("  • Park   in back ")).toBe("Park in back");
    expect(cleanBullet("- Doors at 8")).toBe("Doors at 8");
    expect(cleanBullet("")).toBe("");
    expect(cleanBullet("x".repeat(101))).toBeNull();
  });
  it("ends just today (11:59 PM Eastern) or at a date and time that hasn't passed, within a year", () => {
    expect((noteEnds({ ends: "today" }, now) as Date).toISOString()).toBe("2026-12-06T04:59:00.000Z");
    expect((noteEnds({ ends: "until", date: "2026-12-12", time: "18:30" }, now) as Date).toISOString()).toBe("2026-12-12T23:30:00.000Z");
    expect(noteEnds({ ends: "until", date: "2026-12-05", time: "09:00" }, now)).toBe("Pick a date and time that hasn't passed.");
    expect(noteEnds({ ends: "until", date: "2028-01-01", time: "09:00" }, now)).toBe("A note can last up to a year.");
    expect(noteEnds({ ends: "until", date: "", time: "09:00" }, now)).toBe("Pick the date and time it ends.");
    expect(noteEnds({}, now)).toBe("Pick Just today or a date and time.");
  });
});

describe("gym notes: posting and showing on games", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("only the gym's Facilities managers post it; up to 2 bullets; it shows on the gym's games until it ends", async () => {
    const deps = { pool: db.pool, now: () => now };
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('5550501', 'Fay', 'X', '4235550501'), ('5550502', 'Sam', 'X', '4235550502')",
    );
    await db.pool.query("insert into organizations (slug, name, short_name, kind) values ('host', 'Host Rec', 'Host', 'Organization')");
    await db.pool.query("insert into org_role_types (org, role) values ('host', 'Director') on conflict do nothing");
    await grant(db.pool, "5550501 host Director", "5550502 host Director");
    await db.pool.query(
      "insert into director_areas (coach_id, org, area, granted_by) values ('5550501', 'host', 'facilities', 't'), ('5550502', 'host', 'scores', 't')",
    );
    const gym = (await db.pool.query<{ id: string }>("insert into gyms (name, org) values ('Host Gym', 'host') returning id::text")).rows[0].id;

    expect(await gymNotes(db.pool, sam, "host", now)).toBeNull();
    expect(await saveGymNote(deps, sam, gym, { bullets: ["Hi"], ends: "today" })).toMatchObject({ ok: false });
    expect(await saveGymNote(deps, fay, gym, { bullets: ["a", "b", "c"], ends: "today" })).toEqual({ ok: false, message: "A note has up to 2 bullet points." });
    expect(await saveGymNote(deps, fay, gym, { bullets: ["Park in back", ""], ends: "until", date: "2026-12-05", time: "08:00" })).toMatchObject({ ok: false });
    expect(await saveGymNote(deps, fay, gym, { bullets: ["Park in back", "Doors open 8:30"], ends: "until", date: "2099-12-12", time: "18:00" })).toMatchObject({
      ok: false,
      message: "A note can last up to a year.",
    });
    expect(await saveGymNote(deps, fay, gym, { bullets: ["Park in back", "Doors open 8:30"], ends: "today" })).toEqual({ ok: true });
    expect(await gymNotes(db.pool, fay, "host", now)).toMatchObject([{ gym: "Host Gym", bullets: ["Park in back", "Doors open 8:30"], setBy: "Fay X" }]);
    // Ended: no longer shown.
    expect((await gymNotes(db.pool, fay, "host", new Date("2026-12-06T05:00:00Z")))![0].bullets).toBeNull();
    // Basketballs: only its Facilities managers; the gym provides them, or coaches bring their own; stays until changed.
    expect(await setGymBalls(deps, sam, gym, "gym")).toMatchObject({ ok: false });
    expect(await setGymBalls(deps, fay, gym, "balls")).toMatchObject({ ok: false });
    expect(await setGymBalls(deps, fay, gym, "coaches")).toEqual({ ok: true });
    expect(await gymNotes(db.pool, fay, "host", now)).toMatchObject([{ balls: "coaches", ballsBy: "Fay X" }]);
    expect(await setGymBalls(deps, fay, gym, "gym")).toEqual({ ok: true });
    expect((await gymNotes(db.pool, fay, "host", new Date("2027-06-01T12:00:00Z")))![0].balls).toBe("gym");
    // Taken down.
    expect(await saveGymNote(deps, fay, gym, { bullets: [] })).toEqual({ ok: true });
    expect((await gymNotes(db.pool, fay, "host", now))![0].bullets).toBeNull();
  }, 120_000);
});
