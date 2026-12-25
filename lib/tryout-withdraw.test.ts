import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { createTestDb, grant } from "./testing/db";
import { familyPlayers } from "./family-players";
import { askToLeave, leaveRequests, withdrawMyPlayer, withdrawSignup } from "./tryout-withdraw";

const person = (coachId: string, extra: Partial<SessionUser> = {}): SessionUser => ({
  coachId,
  firstName: "P",
  lastName: coachId,
  isDirector: false,
  isCoach: false,
  requestPending: false,
  hasThunderRole: true,
  ...extra,
});

describe("tryout withdraw", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  const now = new Date("2027-01-20T15:00:00Z");
  let sent: Mail[] = [];
  const deps = () => ({ pool: db.pool, now: () => now, send: async (m: Mail) => void sent.push(m) });
  let prog = "";
  let signup = "";
  let kid = "";
  let early = "";
  const mom = person("5550001");
  const other = person("5550002");
  const director = person("5550003", { isDirector: true });

  beforeEach(async () => {
    await db.reset();
    sent = [];
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550001','Mo','Ray','4235550001'), ('5550002','Ot','Her','4235550002'), ('5550003','Di','Rector','4235550003')`,
    );
    await grant(db.pool, "5550003 thunder Director");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550003', 'thunder', 'players', 'x')");
    prog = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by, tryouts) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x', true) returning id::text",
      )
    ).rows[0].id;
    const ev = await db.pool.query<{ id: string }>(
      `insert into events (org, kind, name, starts_at, location, genders, grades, program_id, created_by)
       values ('thunder', 'Tryouts', 'Girls 4 (1)', '2027-01-10T18:00:00Z', 'Gym', '{Girls}', '{4}', $1, 'x'),
              ('thunder', 'Tryouts', 'Girls 4 (2)', '2027-01-31T18:00:00Z', 'Gym', '{Girls}', '{4}', $1, 'x') returning id::text`,
      [prog],
    );
    early = ev.rows[0].id;
    kid = (
      await db.pool.query<{ id: string }>(
        "insert into family_players (org, first_name, last_name, birthdate, gender, grade, created_by) values ('thunder', 'Ava', 'Ray', '2016-05-01', 'Girls', '4', 'x') returning id::text",
      )
    ).rows[0].id;
    await db.pool.query("insert into family_guardians (player_id, cell, role, added_by) values ($1, '4235550001', 'Mother', 'x')", [kid]);
    signup = (
      await db.pool.query<{ id: string }>(
        `insert into tryout_signups (program_id, event_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email, family_player_id)
         values ($1, $2, 'Ava', 'Ray', 'Girls', '4', '2016-05-01', 'School', 'Mo Ray', '4235550001', 'mo@example.com', $3) returning id::text`,
        [prog, early, kid],
      )
    ).rows[0].id;
    for (const e of ev.rows)
      await db.pool.query(
        "insert into event_attendees (event_id, registrant_id, first_name, last_name, gender, grade, grade_sort) values ($1, $2, 'Ava', 'Ray', 'Girls', '4', 4)",
        [e.id, `tryout-${signup}`],
      );
  });

  const attendees = async () =>
    (await db.pool.query<{ e: string }>("select event_id::text as e from event_attendees where registrant_id = $1 order by 1", [`tryout-${signup}`])).rows.map((r) => r.e);

  it("a parent withdraws their own player: off tryouts still to come, kept and marked, emailed; others can't", async () => {
    expect(await withdrawMyPlayer(deps(), other, prog, kid)).toMatchObject({ ok: false });
    expect(await withdrawMyPlayer(deps(), { ...mom, actingBy: { coachId: "x", name: "X" } }, prog, kid)).toMatchObject({ ok: false });
    expect(await withdrawMyPlayer(deps(), mom, prog, kid)).toEqual({ ok: true });
    expect(await attendees()).toEqual([early]); // the tryout already held keeps its check-in
    const s = (await db.pool.query("select withdrawn_by, withdrawn_at is not null as w from tryout_signups where id = $1", [signup])).rows[0];
    expect(s).toEqual({ withdrawn_by: "5550001", w: true });
    expect(sent.map((m) => [m.to, m.subject])).toEqual([["mo@example.com", "Ava is withdrawn from Spring 2027 tryouts"]]);
    // Off the Spring roster board and offers; not registered in My family any more.
    expect((await db.pool.query("select withdrawn from season_players where registrant_id = $1", [`tryout-${signup}`])).rows[0].withdrawn).toBe(true);
    expect((await familyPlayers(db.pool, "thunder", "4235550001", prog))[0].tryout).toBeNull();
    // Again: nothing to withdraw.
    expect(await withdrawMyPlayer(deps(), mom, prog, kid)).toMatchObject({ ok: false });
  });

  it("not once on a team or with an open offer; a Director of Programs can withdraw, others can't", async () => {
    const team = (
      await db.pool.query<{ id: string }>(
        "insert into teams (name, gender, grades, grade_sort, level, created_by, program_id) values ('4G A', 'Girls', '{4}', 4, 'REC', 'x', $1) returning id::text",
        [prog],
      )
    ).rows[0].id;
    await db.pool.query(
      `insert into roster_offers (team_id, registrant_id, signup_id, status, offered_by, offered_at, expires_at) values ($1, $2, $3, 'offered', 'x', $4, $5)`,
      [team, `tryout-${signup}`, signup, now, new Date(now.getTime() + 4 * 86_400_000)],
    );
    expect(await withdrawMyPlayer(deps(), mom, prog, kid)).toEqual({ ok: false, message: "Ava has a team offer. Decline it first, or ask the Director." });
    await db.pool.query("update roster_offers set status = 'declined'");
    expect(await withdrawSignup(deps(), mom, signup)).toMatchObject({ ok: false });
    expect(await withdrawSignup(deps(), director, signup)).toEqual({ ok: true });
    expect((await db.pool.query("select withdrawn_by from tryout_signups where id = $1", [signup])).rows[0].withdrawn_by).toBe("5550003");
  });

  it("on a team: the parent asks to leave instead; the Director and Head Coach are emailed; the Roster shows it", async () => {
    const team = (
      await db.pool.query<{ id: string }>(
        "insert into teams (name, gender, grades, grade_sort, level, created_by, program_id) values ('4G A', 'Girls', '{4}', 4, 'REC', 'x', $1) returning id::text",
        [prog],
      )
    ).rows[0].id;
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell, email) values ('5550004','He','Ad','4235550004','coach@example.com')");
    await db.pool.query("update users set email = 'dir@example.com' where coach_id = '5550003'");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550003', 'thunder', 'teams', 'x')");
    await db.pool.query("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550004', 'HeadCoach', 'x')", [team]);
    await db.pool.query("insert into team_players (team_id, registrant_id, first_name, last_name, gender, grade, grade_sort, rostered_by, rostered_at) values ($1, $2, 'Ava', 'Ray', 'Girls', '4', 4, 'x', now())", [team, `tryout-${signup}`]);
    expect(await withdrawMyPlayer(deps(), mom, prog, kid)).toMatchObject({ ok: false });
    expect((await familyPlayers(db.pool, "thunder", "4235550001", prog))[0].tryout?.team).toEqual({ id: team, name: "4G A", asked: false });
    // Only the player's own parent, for the team they're on; no formula-looking reason.
    expect(await askToLeave(deps(), other, { programId: prog, playerId: kid, teamId: team })).toMatchObject({ ok: false });
    expect(await askToLeave(deps(), mom, { programId: prog, playerId: kid, teamId: team, reason: "=bad" })).toMatchObject({ ok: false });
    expect(await askToLeave(deps(), mom, { programId: prog, playerId: kid, teamId: team, reason: "  Moving away " })).toEqual({ ok: true });
    expect(sent.map((m) => m.to).sort()).toEqual(["coach@example.com", "dir@example.com"]);
    expect(sent[0].subject).toBe("Ava Ray's parent asked to leave 4G A");
    expect(sent[0].text).toContain("Reason: Moving away");
    const req = (await leaveRequests(db.pool, team)).get(`tryout-${signup}`);
    expect(req).toMatchObject({ by: "Mo Ray", reason: "Moving away" });
    expect((await familyPlayers(db.pool, "thunder", "4235550001", prog))[0].tryout?.team?.asked).toBe(true);
    // Asking again sends nothing more; once they're off the team, the Roster's request is gone.
    sent = [];
    expect(await askToLeave(deps(), mom, { programId: prog, playerId: kid, teamId: team })).toEqual({ ok: true });
    expect(sent).toEqual([]);
    await db.pool.query("delete from team_players");
    expect((await leaveRequests(db.pool, team)).size).toBe(0);
  });
});
