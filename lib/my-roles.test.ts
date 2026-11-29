import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { markRegistrationsSeen, myRoles, newRegistrations } from "./my-roles";
import { createTestDb, grant } from "./testing/db";

const who = (coachId: string) => ({ coachId, firstName: "T", lastName: coachId }) as unknown as SessionUser;

describe("My Roles", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  let now = new Date("2026-11-29T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });

  it("a card for each real role, with what's waiting; Owners get new registrations since they last opened Registrations", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Ow', 'N', '4235550001'), ('5550002', 'Su', 'P', '4235550002'), ('5550003', 'No', 'R', '4235550003');
       insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't');
       insert into scenic_divisions (program_id, gender, grade_low, grade_high) select id, 'Boys', 5, 6 from scenic_programs;
       insert into scenic_grade_groups (division_id, grade, level) select id, 6, 'COMP' from scenic_divisions;
       insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups;
       insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, coach_id, created_by, updated_by)
         values ('6B A', 'Boys', 6, 6, 'COMP', '5550003', '5550003', 't', 't'), ('6B B', 'Boys', 6, 6, 'COMP', '5550003', '5550003', 't', 't');`,
    );
    await grant(db.pool, "5550001 scenic-city Owner", "5550002 scenic-city Director");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550002', 'scenic-city', 'support', 't')");
    // One team registered 2 days ago, one 10 days ago (before the first week counted).
    await db.pool.query(
      `insert into scenic_registrations (program_id, team_id, pool_id, registered_by, registered_at)
       select p.id, t.id, po.id, 't', case t.name when '6B A' then '2026-11-27T15:00:00Z'::timestamptz else '2026-11-19T15:00:00Z'::timestamptz end
         from scenic_programs p, scenic_teams t, scenic_pools po`,
    );
    await db.pool.query("insert into support_questions (coach_id, org, question, asked_at) values ('5550003', 'scenic-city', 'Help?', '2026-11-28T15:00:00Z')");

    // No role anywhere: no cards.
    expect(await myRoles(deps(), who("5550003"), "scenic-city")).toEqual([]);

    // The Owner: new registrations first (never looked: the last 7 days), as the $ badge, then what's waiting anywhere.
    // Every organization's roles, from any organization's page: this one first.
    await grant(db.pool, "5550001 thunder Admin");
    const owner = await myRoles(deps(), who("5550001"), "thunder");
    expect(owner.map((c) => [c.org, c.roles])).toEqual([
      ["thunder", ["Admin"]],
      ["scenic-city", ["Owner"]],
    ]);
    const regs = owner[1].items[0];
    expect(regs).toMatchObject({ key: "regs", money: 1, seen: "scenic-city", link: { href: expect.stringContaining("?open=registrations") } });
    expect(regs.details).toEqual([{ main: "6B A", sub: expect.stringContaining("Winter · Nov 27") }]); // what opens in place
    expect(owner[1].items.find((i) => i.key === "chats")?.details[0]).toMatchObject({ main: "No R", sub: expect.stringContaining("Help?") });
    expect(owner[0].items.some((i) => i.money)).toBe(false); // an Admin: no registrations

    // CourtCaptain staff who set up an organization hold its roles by default (given by themselves): not shown there;
    // a role someone else gave them there shows it.
    await db.pool.query("insert into platform_admins (coach_id, granted_by, granted_at, role) values ('5550001', 't', now(), 'Owner')");
    await db.pool.query("insert into organizations (slug, name, short_name, kind) values ('club', 'Club', 'Club', 'Club')");
    await db.pool.query("insert into org_role_types (org, role) values ('club', 'Owner'), ('club', 'Admin') on conflict do nothing");
    await db.pool.query("insert into org_roles (coach_id, org, role, granted_by) values ('5550001', 'club', 'Owner', 'T 5550001'), ('5550001', 'club', 'Admin', 'T 5550001')");
    expect((await myRoles(deps(), who("5550001"), "thunder")).map((c) => c.org)).toEqual(["thunder", "scenic-city"]);
    await db.pool.query("update org_roles set granted_by = 'Someone Else' where org = 'club' and role = 'Admin'");
    expect((await myRoles(deps(), who("5550001"), "thunder")).map((c) => c.org)).toContain("club");
    await db.pool.query("delete from org_roles where org = 'club'");

    // Opening Registrations clears it; a registration after that counts again.
    now = new Date("2026-11-29T16:00:00Z");
    expect(await markRegistrationsSeen(deps(), who("5550001"), "scenic-city")).toBe(true);
    expect((await newRegistrations(db.pool, "5550001", "scenic-city", now)).n).toBe(0);
    await db.pool.query("update scenic_registrations set registered_at = '2026-11-29T17:00:00Z' where team_id = (select id from scenic_teams where name = '6B B')");
    now = new Date("2026-11-29T18:00:00Z");
    expect((await newRegistrations(db.pool, "5550001", "scenic-city", now)).n).toBe(1);

    // Only Owners mark it (others don't see Registrations).
    expect(await markRegistrationsSeen(deps(), who("5550002"), "scenic-city")).toBe(false);
    expect(await markRegistrationsSeen(deps(), who("5550001"), "x'; drop")).toBe(false);

    // A Director: a card per area, only that area's things; never registrations.
    const dir = await myRoles(deps(), who("5550002"), "thunder");
    expect(dir).toEqual([{ org: "scenic-city", name: expect.any(String), roles: ["Director of Support"], items: [expect.objectContaining({ key: "chats", tone: "red" })] }]);
    await db.pool.query("update support_questions set status = 'resolved'");
    expect((await myRoles(deps(), who("5550002"), "scenic-city"))[0].items).toEqual([]);
  }, 60_000);
});
