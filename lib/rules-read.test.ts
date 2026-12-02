import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { markChanges, markRulesRead, rulesReadMetric, rulesToRead } from "./rules-read";
import { parseRules, rulesText, saveRulesText } from "./rules-doc";
import { createTestDb } from "./testing/db";

const person = (coachId: string, firstName: string, extra: Partial<SessionUser> = {}): SessionUser =>
  ({ coachId, firstName, lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false, ...extra }) as SessionUser;
const hal = person("5570001", "Hal"); // Head Coach
const meg = person("5570002", "Meg"); // Team Manager
const sam = person("5570003", "Sam"); // nobody

describe("team staff read the League's rules once", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const one = async (sql: string, p: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, p)).rows[0]?.id as string;
  const now = new Date("2026-12-03T14:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });

  it("asks each staff member once per League with rules, after which it never asks again", async () => {
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('5570001', 'Hal', 'X', '4235570001'), ('5570002', 'Meg', 'X', '4235570002'), ('5570003', 'Sam', 'X', '4235570003')",
    );
    const prog = await one(
      "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('League', 'Winter', '2026-12-05', '2027-02-28', '2026-10-01', '2027-01-31', 't', 't') returning id::text",
    );
    const pool = await one(
      `with d as (insert into scenic_divisions (program_id, gender, grade_low, grade_high) values ($1, 'Boys', 5, 5) returning id),
            g as (insert into scenic_grade_groups (division_id, grade, level) select id, 5, 'COMP' from d returning id)
       insert into scenic_pools (group_id, name) select id, 'A' from g returning id::text`,
      [prog],
    );
    const team = await one(
      "insert into scenic_teams (name, gender, grade_low, grade, level, coach_id, owner_coach_id, created_by, updated_by) values ('Magic', 'Boys', 5, 5, 'COMP', '5570001', '5570001', 't', 't') returning id::text",
    );
    await db.pool.query("insert into scenic_team_staff (team_id, role, first_name, last_name, cell, added_by, coach_id) values ($1, 'Manager', 'Meg', 'X', '4235570002', 't', '5570002')", [team]);

    // Not registered yet, or no rules in the app: nothing.
    expect(await rulesToRead(db.pool, hal, now)).toBeNull();
    await db.pool.query("insert into scenic_registrations (program_id, team_id, pool_id, registered_by) values ($1, $2, $3, 't')", [prog, team, pool]);
    expect(await rulesToRead(db.pool, hal, now)).toBeNull();
    await db.pool.query("update scenic_programs set rules_md = $2 where id = $1", [prog, "# Game rules\n\nPlay nice.\n\n- Four quarters"]);

    // The Head Coach and the Team Manager are asked; someone not on the staff isn't; never while viewed as.
    const r = (await rulesToRead(db.pool, hal, now))!;
    expect(r).toMatchObject({ programId: prog, name: "Winter" });
    expect(r.sections.map((s) => s.title)).toContain("Game rules");
    expect(await rulesToRead(db.pool, meg, now)).not.toBeNull();
    expect(await rulesToRead(db.pool, sam, now)).toBeNull();
    const viewing = person("5570001", "Hal", { actingBy: { coachId: "5570003", name: "Sam" } });
    expect(await rulesToRead(db.pool, viewing, now)).toBeNull();
    expect(await markRulesRead(deps(), viewing, prog, r.version)).toMatchObject({ ok: false });

    const org = (await db.pool.query<{ org: string }>("select org from scenic_programs where id = $1", [prog])).rows[0].org;
    expect(await rulesReadMetric(db.pool, org, now)).toMatchObject({ using: 0, total: 2 });
    // Checked once: never asked again; the Manager still is; the time is kept.
    expect(await markRulesRead(deps(), hal, prog, "old")).toMatchObject({ ok: false, message: /changed/ }); // not the rules shown
    expect(await markRulesRead(deps(), hal, prog, r.version)).toEqual({ ok: true });
    expect(await rulesReadMetric(db.pool, org, now)).toMatchObject({ using: 1, total: 2, percent: 50, waiting: [{ name: "Meg X", teams: ["Magic"] }] });
    expect(await rulesToRead(db.pool, hal, now)).toBeNull();
    expect(await rulesToRead(db.pool, meg, now)).not.toBeNull();
    expect(await markRulesRead(deps(), hal, prog, r.version)).toEqual({ ok: true }); // again: nothing to do
    const kept = await db.pool.query<{ at: Date }>("select read_at as at from league_rules_read where coach_id = '5570001'");
    expect(kept.rows.map((x) => x.at.toISOString())).toEqual([now.toISOString()]);
    expect(await markRulesRead(deps(), sam, prog, r.version)).toEqual({ ok: true }); // not theirs: nothing saved
    expect((await db.pool.query("select 1 from league_rules_read where coach_id = '5570003'")).rowCount).toBe(0);

    // Only spacing changed (a refresh from the Doc): no one asked again.
    await db.pool.query("update scenic_programs set rules_md = $2 where id = $1", [prog, "# Game rules\n\n\nPlay  nice.\n\n- Four quarters  "]);
    expect(await rulesToRead(db.pool, hal, now)).toBeNull();
    // The rules change: Hal is asked again, the new line highlighted and the one taken out listed; Home counts him as not read.
    await db.pool.query("update scenic_programs set rules_md = $2 where id = $1", [prog, "# Game rules\n\nPlay nice.\n\n- Eight-minute quarters"]);
    const again = (await rulesToRead(db.pool, hal, now))!;
    expect(again.changed).toBe(true);
    expect(again.removed).toEqual(["Four quarters"]);
    expect(again.sections.flatMap((x) => x.blocks.filter((b) => b.isNew).map((b) => b.text))).toEqual(["Eight-minute quarters"]);
    expect(await rulesReadMetric(db.pool, org, now)).toMatchObject({ using: 0, total: 2 });
    expect(await markRulesRead(deps(), hal, prog, again.version)).toEqual({ ok: true });
    expect(await rulesToRead(db.pool, hal, now)).toBeNull();

    // Edited in the app (✏️ Edit rules): saved as the rules page, who did it kept; Hal is asked about the new line.
    expect(await saveRulesText(deps(), sam, prog, "   ")).toEqual({ ok: true, sections: 0 }); // blank: the rules page is removed
    expect((await rulesText(db.pool, prog))!.text).toBe("");
    expect(await rulesToRead(db.pool, hal, now)).toBeNull(); // no rules in the app: nothing to read
    expect(await saveRulesText(deps(), sam, prog, "# Game rules\r\n\r\nPlay nice.\r\n\r\n- Ten-minute quarters")).toMatchObject({ ok: true });
    expect((await db.pool.query("select rules_md_by as by from scenic_programs where id = $1", [prog])).rows[0].by).toBe("Sam X");
    const edited = (await rulesToRead(db.pool, hal, now))!;
    expect(edited.sections.flatMap((x) => x.blocks.filter((b) => b.isNew).map((b) => b.text))).toEqual(["Ten-minute quarters"]);
  });

  it("markChanges: nothing new without earlier rules; new blocks and sections marked, removed lines listed", () => {
    const before = parseRules("# A\n\nOne\n\n- Two");
    const now = parseRules("# A\n\nOne\n\n- Three\n\n# B\n\nFour");
    expect(markChanges(now, null).sections.every((x) => !x.isNew && x.blocks.every((b) => !b.isNew))).toBe(true);
    const m = markChanges(now, before);
    expect(m.removed).toEqual(["Two"]);
    expect(m.sections.map((x) => [x.title, x.isNew, x.blocks.map((b) => `${b.text}${b.isNew ? "*" : ""}`)])).toEqual([
      ["A", false, ["One", "Three*"]],
      ["B", true, ["Four*"]],
    ]);
  });
});
