import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { HOURS, myAvailability, officialsAvailability, setAvailability } from "./official-availability";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, extra: Partial<SessionUser> = {}): SessionUser =>
  ({ coachId, firstName: "R", lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false, ...extra }) as SessionUser;
const ref = person("5550201");
const other = person("5550202"); // not on the list

describe("officials' availability", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const now = new Date("2026-11-29T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });

  it("each upcoming Game Day; All day or hours 9 AM–9 PM; the official only, never viewing as them, never a past day", async () => {
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550201', 'R', 'X', '4235550201'), ('5550202', 'O', 'X', '4235550202')");
    await db.pool.query("insert into organizations (slug, name, short_name, kind) values ('refs', 'City Refs', 'Refs', 'Officials')");
    await db.pool.query("insert into org_officials (org, coach_id, added_by, level) values ('refs', '5550201', 'x', 'Student')");
    const prog = (
      await db.pool.query<{ id: string }>(
        `insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by)
         values ('League', 'Winter', '2026-11-21', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't') returning id::text`,
      )
    ).rows[0].id;
    await db.pool.query("insert into game_days (day, created_by) values ('2026-11-21', 't'), ('2026-12-05', 't'), ('2026-12-12', 't')");
    await db.pool.query("insert into program_game_days (program_id, game_day_id, kind, added_by) select $1, id, 'game', 't' from game_days", [prog]);

    expect(await myAvailability(db.pool, other, "refs", now)).toBeNull();
    expect((await myAvailability(db.pool, ref, "refs", now))!.map((d) => `${d.date}:${d.allDay}:${d.hours}`)).toEqual(["2026-12-05:false:", "2026-12-12:false:"]);

    const set = (who: SessionUser, date: string, allDay: boolean, hours: unknown) => setAvailability(deps(), who, { org: "refs", date, allDay, hours });
    expect(await set(ref, "2026-12-05", false, [9, 10, 14])).toEqual({ ok: true });
    expect(await set(ref, "2026-12-12", true, [])).toEqual({ ok: true });
    const mine = await myAvailability(db.pool, ref, "refs", now);
    expect(mine!.map((d) => `${d.date}:${d.allDay}:${d.hours}`)).toEqual(["2026-12-05:false:9,10,14", `2026-12-12:true:${HOURS.join(",")}`]);
    expect(await set(ref, "2026-12-05", false, [])).toEqual({ ok: true }); // not available: saved, no hours
    expect((await myAvailability(db.pool, ref, "refs", now))![0]).toMatchObject({ allDay: false, hours: [], setAt: expect.any(String) });

    expect(await set(ref, "2026-12-05", false, [8])).toMatchObject({ ok: false, message: "Pick hours from 9 AM to 9 PM." });
    expect(await set(ref, "2026-12-05", false, [21])).toMatchObject({ ok: false });
    expect(await set(other, "2026-12-05", true, [])).toMatchObject({ ok: false, message: "Only this group's officials set availability here." });
    expect(await set(person("5550201", { actingBy: { coachId: "9913694", name: "Earl" } }), "2026-12-05", true, [])).toMatchObject({ ok: false });
    expect(await set(ref, "2026-11-21", true, [])).toMatchObject({ ok: false, message: "That Game Day has passed." });
    expect(await set(ref, "2026-12-19", true, [])).toMatchObject({ ok: false, message: "That isn't a Game Day." });

    // The group's Admins set it for an official (who did it kept); nobody else does, and never for someone off the list.
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550203', 'Ada', 'Admin', '4235550203')");
    await db.pool.query("insert into org_role_types (org, role) select 'refs', r from unnest(array['Request', 'Coach', 'Director', 'Admin', 'Owner']) r on conflict do nothing");
    await grant(db.pool, "5550203 refs Admin");
    await db.pool.query("insert into org_features (org, feature, source, turned_on_by) values ('refs', 'court-officials', 'setup', 't'), ('refs', 'court-sync', 'setup', 't')");
    const ada = person("5550203", { firstName: "Ada", lastName: "Admin" });
    const forRef = (who: SessionUser, coachId: string) => setAvailability(deps(), who, { org: "refs", date: "2026-12-12", allDay: false, hours: [10, 11], coachId });
    expect(await forRef(other, "5550201")).toMatchObject({ ok: false });
    expect(await forRef(ada, "5550202")).toMatchObject({ ok: false, message: "That official isn't on this group's list." });
    expect(await forRef(ada, "5550201")).toEqual({ ok: true });
    expect(await officialsAvailability(db.pool, other, "refs", now)).toBeNull();
    const all = await officialsAvailability(db.pool, ada, "refs", now);
    expect(all!["5550201"].map((d) => `${d.date}:${d.hours}:${d.setBy ?? ""}`)).toEqual(["2026-12-05::R X", "2026-12-12:10,11:Ada Admin"]);
  }, 60_000);
});
