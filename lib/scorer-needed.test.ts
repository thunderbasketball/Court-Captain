import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { scorerCount, setAssigner, setDirectorRoleActive } from "./org-admin";
import { orgMetrics } from "./org-metrics";
import { scoresFor } from "./scores";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string) => ({ coachId, firstName, lastName: "X" }) as SessionUser;
const olive = person("5550201", "Olive"); // Owner
const nate = person("5550202", "Nate"); // one of its people

describe("a host needs a Scorer", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("warned only when it hosts and has a gym; an Owner or someone new can be named; switched off counts as none", async () => {
    const deps = { pool: db.pool, now: () => new Date("2026-11-25T15:00:00Z") };
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550201', 'Olive', 'X', '4235550201'), ('5550202', 'Nate', 'X', '4235550202');
       insert into organizations (slug, name, short_name, kind) values ('high', 'High School', 'High', 'School');
       insert into org_role_types (org, role) values ('high', 'Owner'), ('high', 'Admin'), ('high', 'Director'), ('high', 'Request') on conflict do nothing;`,
    );
    await grant(db.pool, "5550201 high Owner", "5550201 high Admin", "5550201 high Director", "5550202 high Request");
    const warned = async () => (await orgMetrics(deps, olive, "high"))?.missingRoles.find((r) => r.area === "scores") ?? null;

    expect(await scorerCount(db.pool, "high")).toBeNull(); // doesn't host
    await db.pool.query("insert into org_features (org, feature, source, turned_on_by) values ('high', 'court-sync', 'setup', 't')");
    expect(await scorerCount(db.pool, "high")).toBeNull(); // no gym
    expect(await warned()).toBeNull();
    const gym = (await db.pool.query<{ id: string }>("insert into gyms (name, org) values ('Main', 'high') returning id::text")).rows[0].id;
    expect(await scorerCount(db.pool, "high")).toBeNull(); // a gym, but no League games there (only other leagues' games)
    expect(await warned()).toBeNull();
    // A League game scheduled at its gym: now it needs a Scorer.
    const one = async (sql: string, params: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, params)).rows[0].id;
    const prog = await one(
      "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'W', current_date, current_date + 60, current_date - 30, current_date, 't', 't') returning id::text",
    );
    const div = await one("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 4, 4) returning id::text", [prog]);
    const grp = await one("insert into scenic_grade_groups (division_id, grade, level) values ($1, 4, 'REC') returning id::text", [div]);
    const pool = await one("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [grp]);
    const team = await one(
      "insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, created_by, updated_by) values ('4B Test', 'Boys', 4, 4, 'REC', '5550201', 't', 't') returning id::text",
    );
    await db.pool.query("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) values ($1, $2, $3, 't')", [prog, team, pool]);
    await db.pool.query(
      "insert into scenic_matchups (program_id, division_id, day, team_a, starts, court_key, created_by) values ($1, $2, current_date + 7, $3, '10:00', $4, 't')",
      [prog, div, team, `o${gym}`],
    );
    expect(await scorerCount(db.pool, "high")).toBe(0); // an Owner isn't one until named
    expect((await warned())?.options).toEqual([{ id: "5550201", name: "Olive X", me: true }]); // its staff only (Nate coaches), and yourself
    // CourtCaptain staff holding a role here see themselves, first; nobody else does.
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550209', 'Zed', 'Z', '4235550209')");
    await db.pool.query("insert into platform_admins (coach_id, granted_by, granted_at) values ('5550209', 't', now())");
    await grant(db.pool, "5550209 high Owner", "5550209 high Admin");
    const zed = { ...olive, coachId: "5550209", firstName: "Zed", lastName: "Z" };
    expect((await orgMetrics(deps, zed, "high"))!.missingRoles[0].options.map((o) => [o.name, o.me])).toEqual([["Zed Z", true], ["Olive X", false]]);
    expect((await warned())?.options.map((o) => o.name)).toEqual(["Olive X"]);
    expect(await orgMetrics(deps, nate, "high")).toBeNull(); // only Owners and Admins see it

    // Only an Admin names one; a host with no CourtPlayers or CourtEvents can too, and its Owner can be it.
    expect(await setAssigner(deps, nate, "high", "5550202", true, "scores")).toMatchObject({ ok: false });
    expect(await setAssigner(deps, olive, "high", "5550202", true, "players")).toMatchObject({ ok: false });
    expect(await setAssigner(deps, olive, "high", "5550202", true, "officials")).toMatchObject({ ok: false }); // no CourtOfficials
    expect(await setAssigner(deps, olive, "high", "5550201", true, "scores")).toEqual({ ok: true });
    expect(await scorerCount(db.pool, "high")).toBe(1);
    expect(await warned()).toBeNull();
    expect(await setAssigner(deps, olive, "high", "5550201", false, "scores")).toEqual({ ok: true });
    expect(await scorerCount(db.pool, "high")).toBe(0);
    expect(await setAssigner(deps, olive, "high", "5550202", true, "scores")).toEqual({ ok: true });
    expect(await scoresFor(db.pool, nate, "high")).toBe(true);
    expect(await scorerCount(db.pool, "high")).toBe(1);

    expect(await setDirectorRoleActive(deps, olive, "high", "scores", false)).toEqual({ ok: true });
    expect(await scorerCount(db.pool, "high")).toBe(0);
    expect(await warned()).toMatchObject({ off: true });
    expect(await setAssigner(deps, olive, "high", "5550201", true, "scores")).toMatchObject({ ok: false });
  }, 60_000);
});
