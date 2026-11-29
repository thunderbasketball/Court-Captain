import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { programRules, teamLeagues, teamRules } from "./league-rules";
import { rulesHref } from "./rules-link";
import { createTestDb } from "./testing/db";

describe("League rules for teams", () => {
  it("open at the rules page in the app first, else the link, else the PDF", () => {
    expect(rulesHref({ id: "3", page: true, url: "https://docs.google.com/document/d/x", pdf: true })).toBe("/rules/3");
    expect(rulesHref({ id: "3", page: false, url: "https://example.org/rules", pdf: true })).toBe("https://example.org/rules");
    expect(rulesHref({ id: "3", page: false, url: null, pdf: true })).toBe("/program-rules/3");
    expect(rulesHref({ id: "3", page: false, url: null, pdf: false })).toBeNull();
  });

  describe("read", () => {
    let db: Awaited<ReturnType<typeof createTestDb>>;
    beforeAll(async () => {
      db = await createTestDb();
    }, 180_000);
    afterAll(async () => db?.drop());

    it("each current League a team is registered in (not taken out) that has rules, by its Thunder, club or League team", async () => {
      await db.pool.query(
        `insert into users (coach_id, first_name, last_name, cell) values ('5550003', 'Co', 'Ach', '4235550003');
         insert into teams (name, gender, grades, grade_sort, level, created_by) values ('6B T', 'Boys', '{6}', 6, 'COMP', 't');
         insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by, rules_md)
           values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't', '# Rules'),
                  ('League', 'Old', '2025-12-05', '2026-02-28', '2025-10-01', '2026-02-14', 't', 't', '# Old'),
                  ('League', 'None', '2026-12-05', '2027-02-28', '2026-10-01', '2027-02-14', 't', 't', null);
         insert into scenic_divisions (program_id, gender, grade_low, grade_high) select id, 'Boys', 5, 6 from scenic_programs;
         insert into scenic_grade_groups (division_id, grade, level) select id, 6, 'COMP' from scenic_divisions;
         insert into scenic_pools (group_id, name) select id, 'A' from scenic_grade_groups;
         insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, thunder_team_id, created_by, updated_by) select '6B T', 'Boys', 6, 6, 'COMP', '5550003', '5550003', id, 't', 't' from teams;
         insert into scenic_teams (name, gender, grade_low, grade, level, owner_coach_id, coach_id, created_by, updated_by) values ('Solo', 'Boys', 6, 6, 'COMP', '5550003', '5550003', 't', 't');
         insert into scenic_registrations (program_id, team_id, pool_id, registered_by)
           select p.id, t.id, (select po.id from scenic_pools po join scenic_grade_groups g on g.id = po.group_id join scenic_divisions d on d.id = g.division_id where d.program_id = p.id), 't'
             from scenic_programs p, scenic_teams t;
         update scenic_registrations set removed_by = 't' where team_id = (select id from scenic_teams where name = 'Solo');`,
      );
      const now = new Date("2026-11-29T15:00:00Z");
      const thunder = (await db.pool.query<{ id: string }>("select id::text from teams")).rows[0].id;
      const winter = (await db.pool.query<{ id: string }>("select id::text from scenic_programs where name = 'Winter'")).rows[0].id;
      expect(await teamRules(db.pool, "thunder", [thunder], now)).toEqual({ [thunder]: [{ id: winter, name: "Winter", href: `/rules/${winter}` }] });
      // Every current League it plays in, rules or not (🏆 League standings & schedule), with whose it is.
      expect((await teamLeagues(db.pool, "thunder", [thunder], now))[thunder].map((l) => [l.name, l.org, l.href])).toEqual([
        ["None", "scenic-city", null],
        ["Winter", "scenic-city", `/rules/${winter}`],
      ]);
      const solo = (await db.pool.query<{ id: string }>("select id::text from scenic_teams where name = 'Solo'")).rows[0].id;
      expect(await teamRules(db.pool, "league", [solo], now)).toEqual({}); // taken out
      expect(await teamRules(db.pool, "org", ["x"], now)).toEqual({});
      expect([...(await programRules(db.pool, [winter, "999"])).entries()]).toEqual([[winter, `/rules/${winter}`]]);
    }, 60_000);
  });
});
