import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { hideSetup, setupView } from "./org-setup";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string) => ({ coachId, firstName, lastName: "X" }) as SessionUser;
const olive = person("5550301", "Olive"); // Owner
const dan = person("5550302", "Dan"); // Director
const cody = person("5550303", "Cody"); // a coach there

describe("📋 Get set up", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("ticks each step from the app, shows only to Owners, Admins and Directors, and goes once done or hidden", async () => {
    const q = db.pool;
    await q.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550301', 'Olive', 'X', '4235550301'),
         ('5550302', 'Dan', 'X', '4235550302'), ('5550303', 'Cody', 'X', '4235550303');
       insert into organizations (slug, name, short_name, kind) values ('hoops', 'Hoops Club', 'Hoops', 'Club'),
         ('refs', 'Refs', 'Refs', 'Officials');
       insert into org_role_types (org, role) values ('hoops', 'Owner'), ('hoops', 'Admin'), ('hoops', 'Director'), ('hoops', 'Request'),
         ('refs', 'Owner'), ('refs', 'Admin') on conflict do nothing;`,
    );
    await grant(q, "5550301 hoops Owner", "5550301 hoops Admin", "5550302 hoops Director", "5550303 hoops Request", "5550301 refs Owner", "5550301 refs Admin");
    const done = async (v = olive) => (await setupView(q, v, "hoops"))?.steps.filter((s) => s.done).map((s) => s.key) ?? null;

    expect(await setupView(q, cody, "hoops")).toBeNull(); // not staff there
    expect(await setupView(q, olive, "thunder")).toBeNull(); // Thunder: set up, in its own tables
    expect(await setupView(q, olive, "refs")).toBeNull(); // an Officials group has its own steps (not yet)
    const fresh = (await setupView(q, dan, "hoops"))!;
    expect(fresh.steps.map((s) => s.key)).toEqual(["logo", "teams", "coaches", "register"]); // no gym line: it neither hosts nor practices
    expect([fresh.done, fresh.required]).toEqual([0, 4]);
    // Hosting (CourtSync): its gym is a step too.
    await q.query("insert into org_features (org, feature, source, turned_on_by) values ('hoops', 'court-sync', 'setup', 't')");
    expect((await setupView(q, dan, "hoops"))!.steps.map((s) => s.key)).toContain("gym");
    expect((await setupView(q, dan, "hoops"))!.required).toBe(5);

    await q.query("update organizations set logo = '\\x89'::bytea where slug = 'hoops'");
    const team = (
      await q.query<{ id: string }>(
        "insert into org_teams (org, name, gender, grade_low, grade, level, created_by) values ('hoops', '4B Hoops', 'Boys', 4, 4, 'REC', 't') returning id::text",
      )
    ).rows[0].id;
    expect(await done()).toEqual(["logo", "teams"]);
    expect((await setupView(q, olive, "hoops"))!.steps[2].label).toContain("(1 without one)");
    await q.query("insert into org_team_coaches (team_id, coach_id, role, added_by) values ($1, '5550303', 'HeadCoach', 't')", [team]);
    await q.query("insert into gyms (name, org) values ('Main', 'hoops')");
    expect(await done()).toEqual(["logo", "teams", "coaches", "gym"]);

    // Registered for an event: every step done, so it's gone.
    const one = async (sql: string, params: unknown[] = []) => (await q.query<{ id: string }>(sql, params)).rows[0].id;
    const prog = await one(
      "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'W', current_date, current_date + 60, current_date - 30, current_date, 't', 't') returning id::text",
    );
    const st = await one(
      "insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, org_team_id, created_by, updated_by) values ('4B Hoops', 'Boys', 4, 4, 'REC', '5550301', $1, 't', 't') returning id::text",
      [team],
    );
    const div = await one("insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 4, 4) returning id::text", [prog]);
    const grp = await one("insert into scenic_grade_groups (division_id, grade, level) values ($1, 4, 'REC') returning id::text", [div]);
    const pool = await one("insert into scenic_pools (group_id, name) values ($1, 'A') returning id::text", [grp]);
    await q.query("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) values ($1, $2, $3, 't')", [prog, st, pool]);
    expect(await setupView(q, olive, "hoops")).toBeNull();

    // Not now: only staff; gone for everyone there for a month, then back while a step is left.
    await q.query("delete from scenic_registrations");
    expect(await setupView(q, olive, "hoops")).not.toBeNull();
    expect(await hideSetup(q, cody, "hoops", new Date())).toMatchObject({ ok: false });
    expect(await hideSetup(q, dan, "hoops", new Date())).toEqual({ ok: true });
    expect(await setupView(q, olive, "hoops")).toBeNull();
    const later = (days: number) => new Date(Date.now() + days * 86_400_000);
    expect(await setupView(q, olive, "hoops", later(29))).toBeNull();
    expect(await setupView(q, olive, "hoops", later(31))).not.toBeNull(); // asks again after a month
    expect((await q.query("select hidden_by from org_setup_hidden where org = 'hoops'")).rows).toEqual([{ hidden_by: "Dan X" }]);
  });
});
