import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { classicReport, cleanWhat, maskPath, newViewFor, recordClassic } from "./classic-view";
import { createTestDb } from "./testing/db";

const NOW = new Date("2026-12-21T15:00:00Z");
const who = (coachId: string, extra: Partial<SessionUser> = {}) => ({ coachId, ...extra }) as SessionUser;

describe("Classic view tracking", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("pages are kept without their numbers or query; card titles are one short line", () => {
    expect(maskPath("/org/thunder/teams/2373?teampage=19")).toBe("/org/thunder/teams/#");
    expect(maskPath("/events/550e8400-e29b-41d4-a716-446655440000")).toBe("/events/#");
    expect(maskPath("")).toBe("/");
    expect(cleanWhat("  Staff,\n Roster   & Uniforms ")).toBe("Staff, Roster & Uniforms");
    expect(cleanWhat("x".repeat(200))).toHaveLength(80);
  });

  it("records switches, pages and cards, not View As or CourtCaptain staff; the report counts the last 7 days", async () => {
    const deps = { pool: db.pool, now: () => NOW };
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Al', 'Coach', '4235550001'), ('5550002', 'Bo', 'Staff', '4235550002')",
    );
    await db.pool.query("insert into platform_admins (coach_id, granted_by) values ('5550002', 't')");
    await recordClassic(deps, who("5550001"), "thunder", "switch", "");
    await recordClassic(deps, who("5550001"), "thunder", "page", "/org/thunder/teams/12");
    await recordClassic(deps, who("5550001"), "thunder", "page", "/org/thunder/teams/34");
    await recordClassic(deps, who("5550001"), "thunder", "card", "Practices");
    await recordClassic(deps, who("5550001"), "bad org!", "back", "");
    await recordClassic(deps, who("5550002"), "thunder", "switch", ""); // CourtCaptain staff
    await recordClassic(deps, who("5550001", { actingBy: { coachId: "5550002" } } as Partial<SessionUser>), "thunder", "switch", ""); // View As
    await recordClassic({ pool: db.pool, now: () => new Date("2026-12-01T15:00:00Z") }, who("5550001"), "thunder", "switch", ""); // too old

    const r = await classicReport(deps, 7);
    expect(r).toMatchObject({ people: 1, switches: 1, backs: 1 });
    expect(r.pages).toEqual([{ what: "/org/thunder/teams/#", n: 2, people: 1 }]);
    expect(r.cards).toEqual([{ what: "Practices", n: 1, people: 1 }]);
    expect(r.who).toEqual([{ name: "Al Coach", org: "thunder", switches: 1, last: NOW.toISOString() }]);
    const orgs = (await db.pool.query<{ org: string | null }>("select org from classic_events where kind = 'back'")).rows;
    expect(orgs).toEqual([{ org: null }]);
  });

  it("the new view is for anyone with an organization role, a team or an officials level; anyone else keeps the Classic Home", async () => {
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550003', 'Cy', 'Ref', '4235550003'), ('5550004', 'Di', 'Owner', '4235550004')");
    await db.pool.query("insert into org_roles (coach_id, org, role, granted_by) values ('5550004', 'thunder', 'Owner', 't')");
    expect(await newViewFor(db.pool, "5550003")).toBe(false);
    await db.pool.query("insert into organizations (slug, name, short_name) values ('refs', 'Refs', 'Refs') on conflict do nothing");
    await db.pool.query("insert into org_officials (org, coach_id, added_by, level) values ('refs', '5550003', 't', 'Certified')");
    expect(await newViewFor(db.pool, "5550003")).toBe(true);
    expect(await newViewFor(db.pool, "5550004")).toBe(true);
  });
});
