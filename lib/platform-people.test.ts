import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { deletePerson, people } from "./platform-people";
import { createTestDb, grant } from "./testing/db";

const who = (coachId: string) => ({ coachId, firstName: "T", lastName: coachId }) as unknown as SessionUser;

describe("CourtCaptain's People list", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("every login with its type in each organization and that organization's features; staff only", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Sa', 'Staff', '4235550001'), ('5550002', 'Di', 'Rector', '4235550002'),
         ('5550003', 'Co', 'Ach', '4235550003'), ('5550004', 'Lo', 'Gin', '4235550004');
       insert into platform_admins (coach_id, granted_by, granted_at, role) values ('5550001', 't', now(), 'Owner');
       insert into teams (name, gender, grades, grade_sort, level, created_by) values ('5B T', 'Boys', '{5}', 5, 'REC', 't');
       insert into team_staff (team_id, coach_id, role, added_by) select id, '5550003', 'HeadCoach', 't' from teams;
       insert into org_features (org, feature, source, turned_on_by, turned_on_at) values ('thunder', 'court-players', 'setup', 't', now()) on conflict do nothing;`,
    );
    await grant(db.pool, "5550002 thunder Director");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550002', 'thunder', 'support', 't')");
    expect(await people(db.pool, who("5550002"))).toBeNull(); // not staff
    const list = (await people(db.pool, who("5550001")))!;
    const of = (name: string) => list.find((p) => p.name.endsWith(name))!;
    expect(list.map((p) => p.name)).toEqual(["Co Ach", "Lo Gin", "Di Rector", "Sa Staff"]); // by last name
    expect(of("Staff").kind).toBe("Staff");
    expect(of("Rector")).toMatchObject({ kind: "Director", orgs: [{ org: "thunder", types: ["Director of Support"], features: expect.arrayContaining(["CourtPlayers"]) }] });
    expect(of("Ach")).toMatchObject({ kind: "Coach", orgs: [{ org: "thunder", types: ["Head Coach · 5B T"] }] });
    expect(of("Gin")).toMatchObject({ kind: "Login only", orgs: [], blocker: null, lastLogin: null });

    // Delete: staff only; never yourself; never someone with a role, a team or staff; a login only goes for good.
    expect(of("Staff").blocker).toMatch(/yourself/);
    expect(of("Rector").blocker).toMatch(/role/);
    expect(of("Ach").blocker).toMatch(/team/);
    expect(await deletePerson({ pool: db.pool }, who("5550002"), "5550004")).toMatchObject({ ok: false, message: /CourtCaptain staff/ });
    expect(await deletePerson({ pool: db.pool }, who("5550001"), "5550001")).toMatchObject({ ok: false });
    expect(await deletePerson({ pool: db.pool }, who("5550001"), "5550003")).toMatchObject({ ok: false, message: /team/ });
    expect(await deletePerson({ pool: db.pool }, who("5550001"), "5550004")).toEqual({ ok: true, name: "Lo Gin" });
    expect((await people(db.pool, who("5550001")))!.map((p) => p.name)).not.toContain("Lo Gin");
    expect(await deletePerson({ pool: db.pool }, who("5550001"), "5550004")).toMatchObject({ ok: false, message: /no longer exists/ });
  }, 60_000);
});
