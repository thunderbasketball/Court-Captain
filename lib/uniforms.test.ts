import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { addPlayers } from "./rosters";
import { createTestDb } from "./testing/db";
import { familyTeams } from "./family-team";
import {
  answerUniform,
  duplicateNumbers,
  canUnlockUniforms,
  isMissing,
  listUniformOrders,
  listUniforms,
  markUniformAdded,
  newDesignByTeam,
  saveUniform,
  setNeedsUniform,
  setUniformLock,
  uniformRequests,
  uniformsMissing,
} from "./uniforms";

const person = (coachId: string, firstName: string, isDirector = false): SessionUser => ({
  coachId,
  firstName,
  lastName: "X",
  isDirector,
  isCoach: true,
  requestPending: false,
  hasThunderRole: true,
});
const director = person("9913694", "Earl", true);
const parent = person("5550001", "Tess"); // Team Parent on the team
const stranger = person("5550002", "Amy");

describe("uniforms", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  const deps = () => ({ pool: db.pool, now: () => new Date("2026-10-30T12:00:00Z") });
  let team = "";

  beforeEach(async () => {
    await db.reset();
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Tess', 'X', '4235550001'), ('5550002', 'Amy', 'X', '4235550002')`,
    );
    const t = await db.pool.query<{ id: string }>(
      `insert into teams (name, gender, grades, grade_sort, level, created_by) values ('4G A', 'Girls', '{4}', 4, 'REC', 'x') returning id::text`,
    );
    team = t.rows[0].id;
    await db.pool.query(`insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550001', 'TeamParent', 'x')`, [
      team,
    ]);
    for (const [id, first, last, needed, size, num] of [
      ["r1", "Ava", "Zed", true, "YM", "9"],
      ["r2", "Bea", "Young", false, "YL", "12"],
      ["r3", "Cy", "Xu", true, null, null],
    ] as const) {
      await db.pool.query(
        `insert into registrations (registrant_id, registration_id, first_name, last_name, gender, grade, grade_sort, program, raw,
                                    imported_at, imported_by, uniform_needed, uniform_size, uniform_number)
         values ($1, $1, $2, $3, 'Girls', '4', 4, 'x', '{}', now(), 'x', $4, $5, $6)`,
        [id, first, last, needed, size, num],
      );
    }
    await addPlayers(deps(), director, team, ["r1", "r2", "r3"]);
  });

  it("lists the roster with what was ordered; the parent's request is only a hint", async () => {
    const rows = await listUniforms(deps(), parent, team);
    expect(rows?.map((r) => [r.firstName, r.ordered, r.askedSize, r.askedNumber, r.number])).toEqual([
      ["Cy", true, null, null, null],
      ["Bea", false, "YL", "12", null],
      ["Ava", true, "YM", "9", null],
    ]);
    expect(await uniformsMissing(deps(), team)).toBe(3);
    expect(await listUniforms(deps(), stranger, team)).toBeNull();
  });

  it("needs a number for everyone and a size for those who ordered; who set it is recorded", async () => {
    expect(await saveUniform(deps(), parent, team, "r2", { number: "12" })).toMatchObject({ ok: true, updatedBy: "Tess X" });
    expect(await saveUniform(deps(), parent, team, "r1", { number: "9" })).toMatchObject({ ok: true });
    expect(await uniformsMissing(deps(), team)).toBe(2); // Ava still needs a size, Cy everything
    expect(await saveUniform(deps(), director, team, "r1", { size: "YM" })).toMatchObject({ ok: true, updatedBy: "Earl X" });
    const ava = (await listUniforms(deps(), parent, team))!.find((r) => r.registrantId === "r1")!;
    expect(ava).toMatchObject({ number: "9", size: "YM", updatedBy: "Earl X" }); // saving the size kept the number
    expect(isMissing(ava)).toBe(false);
    expect(await uniformsMissing(deps(), team)).toBe(1);
    expect(await saveUniform(deps(), parent, team, "r1", { size: null })).toMatchObject({ ok: true });
    expect(await uniformsMissing(deps(), team)).toBe(2);
  });

  it("a duplicate number is allowed but reported", async () => {
    await saveUniform(deps(), parent, team, "r1", { number: "5" });
    expect(await saveUniform(deps(), parent, team, "r3", { number: "5" })).toMatchObject({ ok: true, duplicates: ["5"] });
    expect(duplicateNumbers((await listUniforms(deps(), parent, team))!)).toEqual(new Set(["5"]));
    expect(await saveUniform(deps(), parent, team, "r3", { number: "6" })).toMatchObject({ ok: true, duplicates: [] });
    expect(await saveUniform(deps(), parent, team, "r3", { number: "05" })).toMatchObject({ ok: true, duplicates: ["5"] }); // 05 is #5
    expect(await saveUniform(deps(), parent, team, "r3", { number: "00" })).toMatchObject({ ok: true, duplicates: [] });
    await saveUniform(deps(), parent, team, "r2", { number: "0" });
    expect(duplicateNumbers((await listUniforms(deps(), parent, team))!)).toEqual(new Set()); // 0 and 00 differ
  });

  it("Directors see every uniform ordered, with its number and size", async () => {
    await saveUniform(deps(), parent, team, "r1", { number: "9", size: "AXS" });
    expect((await listUniformOrders(deps(), director)).map((r) => [r.team, r.lastName, r.number, r.size])).toEqual([
      ["4G A", "Xu", null, null],
      ["4G A", "Zed", "9", "AXS"],
    ]); // Bea didn't order one
    await expect(listUniformOrders(deps(), parent)).rejects.toThrow();
  });

  it("checks every value and who's asking", async () => {
    expect(await saveUniform(deps(), parent, team, "r1", { number: "100" })).toMatchObject({ ok: false });
    expect(await saveUniform(deps(), parent, team, "r1", { number: "=1+1" })).toMatchObject({ ok: false });
    expect(await saveUniform(deps(), parent, team, "r1", { size: "Huge" })).toMatchObject({ ok: false });
    expect(await saveUniform(deps(), parent, team, "r1", { size: "A2XL" })).toMatchObject({ ok: false });
    expect(await saveUniform(deps(), parent, team, "nobody", { number: "1" })).toMatchObject({ ok: false });
    expect(await saveUniform(deps(), stranger, team, "r1", { number: "1" })).toMatchObject({ ok: false });
    expect(await saveUniform(deps(), parent, team, "r1", {})).toMatchObject({ ok: false });
  });

  it("the Director of Uniforms ticks Needs a uniform (coaches ask the parent instead); it's listed on Home to add to the TeamSnap order until marked Added", async () => {
    // Bea's family didn't order one: she needs only a number until her coach ticks the box.
    await saveUniform(deps(), parent, team, "r2", { number: "12" });
    expect(await uniformsMissing(deps(), team)).toBe(2); // Ava (no number) and Cy (no number or size)
    expect(await setNeedsUniform(deps(), stranger, team, "r2", true)).toMatchObject({ ok: false });
    expect(await setNeedsUniform(deps(), parent, team, "r2", true)).toMatchObject({ ok: false, message: /Ask the parent to order/ });
    expect(await setNeedsUniform(deps(), director, team, "r1", true)).toEqual({
      ok: false,
      message: "Their family already ordered a uniform.",
    });
    expect(await setNeedsUniform(deps(), director, team, "r2", true)).toEqual({ ok: true, by: "Earl X" });
    const bea = async () => (await listUniforms(deps(), parent, team))!.find((r) => r.registrantId === "r2")!;
    expect(await bea()).toMatchObject({
      ordered: true,
      registered: false,
      neededBy: "Earl X",
      addedBy: null,
      number: "12",
      late: true,
    });
    expect((await listUniforms(deps(), parent, team))!.find((r) => r.registrantId === "r1")!.late).toBe(false); // ordered at registration
    expect(await uniformsMissing(deps(), team)).toBe(3); // now Bea needs a size too
    expect((await listUniformOrders(deps(), director)).map((o) => o.lastName)).toContain("Young");

    // Home: Directors of Programs only. Added needs a size first.
    expect(await uniformRequests(deps(), parent)).toBeNull();
    expect((await uniformRequests(deps(), director))!.map((r) => [r.firstName, r.team, r.size, r.neededBy])).toEqual([
      ["Bea", "4G A", null, "Earl X"],
    ]);
    expect(await markUniformAdded(deps(), director, team, "r2")).toMatchObject({ ok: false, message: /size first/ });
    await saveUniform(deps(), parent, team, "r2", { size: "YL" });
    expect(await markUniformAdded(deps(), parent, team, "r2")).toMatchObject({ ok: false });
    expect(await markUniformAdded(deps(), director, team, "r2")).toEqual({ ok: true });
    expect(await uniformRequests(deps(), director)).toEqual([]);
    expect(await bea()).toMatchObject({ ordered: true, addedBy: "Earl X", size: "YL" });

    // Once on the order, only a Director of Programs can untick it; unticking clears the size.
    expect(await setNeedsUniform(deps(), parent, team, "r2", false)).toMatchObject({
      ok: false,
      message: /already on the TeamSnap order/,
    });
    expect(await setNeedsUniform(deps(), director, team, "r2", false)).toMatchObject({ ok: true });
    expect(await bea()).toMatchObject({ ordered: false, neededBy: null, addedBy: null, size: null, number: "12" });

    // The sheet showing the order takes them off the list too.
    await setNeedsUniform(deps(), director, team, "r2", true);
    await db.pool.query("update registrations set uniform_needed = true where registrant_id = 'r2'");
    expect(await uniformRequests(deps(), director)).toEqual([]);
    // The Uniform Fee added to a family that answered NO: ordered, marked ✱ (added after registration).
    await db.pool.query(`update team_uniforms set needs_uniform_at = null, needs_uniform_by = null where registrant_id = 'r2'`);
    await db.pool.query(
      `update registrations set raw = '{"Uniform Needed?": "NO", "NEW Uniform Fee": "Uniform Fee"}' where registrant_id = 'r2'`,
    );
    expect((await listUniformOrders(deps(), director)).map((o) => [o.lastName, o.late])).toContainEqual(["Young", true]);
    expect((await listUniformOrders(deps(), director)).map((o) => [o.lastName, o.late])).toContainEqual(["Zed", false]);
  });
  it("a player who has their uniform is locked until a coach, Admin, Director of Programs or Owner unlocks it", async () => {
    await saveUniform(deps(), parent, team, "r1", { number: "9", size: "YM" });
    await saveUniform(deps(), parent, team, "r2", { number: "12" }); // Bea didn't order one: a number means she has hers
    const send = await db.pool.query<{ id: string }>(
      `insert into uniform_vendor_sends (org, order_no, sent_to, players, everyone, sent_by, sent_at)
       values ('thunder', '20261020', 'v@x.com', 1, false, 'Earl X', '2026-10-20T15:00:00Z') returning id::text`,
    );
    await db.pool.query(
      `insert into uniform_vendor_sent (send_id, team_id, registrant_id, team, gender, name, number, size)
       values ($1, $2, 'r1', '4G A', 'Girls', 'ZED', '9', 'YM')`,
      [send.rows[0].id, team],
    );
    // A family who didn't order one can still be ticked Needs a uniform (lost or outgrown) though her number is locked.
    expect(await setNeedsUniform(deps(), director, team, "r2", true)).toMatchObject({ ok: true });
    expect(await setNeedsUniform(deps(), parent, team, "r2", false)).toMatchObject({ ok: true });
    const row = async (id: string) => (await listUniforms(deps(), parent, team))!.find((r) => r.registrantId === id)!;
    expect(await row("r1")).toMatchObject({ orderNo: "20261020", locked: true });
    expect(await row("r2")).toMatchObject({ orderNo: null, locked: true });
    expect(await row("r3")).toMatchObject({ locked: false }); // ordered, not sent yet
    for (const who of [parent, director]) {
      expect(await saveUniform(deps(), who, team, "r1", { number: "10" })).toMatchObject({ ok: false });
      expect(await saveUniform(deps(), who, team, "r2", { number: "13" })).toMatchObject({ ok: false });
    }
    // A Team Parent can't unlock; a team coach can.
    expect(await setUniformLock(deps(), parent, team, "r1", true)).toMatchObject({ ok: false });
    expect(await canUnlockUniforms(db.pool, parent, team)).toBe(false);
    await db.pool.query(`insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550002', 'AsstCoach', 'x')`, [team]);
    expect(await canUnlockUniforms(db.pool, stranger, team)).toBe(true);
    expect(await setUniformLock(deps(), stranger, team, "r1", true)).toMatchObject({ ok: true, by: "Amy X", locked: false });
    expect(await row("r1")).toMatchObject({ locked: false, unlockedBy: "Amy X" });
    // Changed after the order: off that order (it goes in the next one).
    expect(await saveUniform(deps(), parent, team, "r1", { number: "10" })).toMatchObject({ ok: true });
    expect(await row("r1")).toMatchObject({ orderNo: null, locked: false });
    // Lock again (any of the staff), and the director unlocks Bea.
    expect(await setUniformLock(deps(), parent, team, "r1", false)).toMatchObject({ ok: true, locked: false }); // not on an order now
    expect(await setUniformLock(deps(), director, team, "r2", true)).toMatchObject({ ok: true, locked: false });
    expect(await saveUniform(deps(), parent, team, "r2", { number: "13" })).toMatchObject({ ok: true });
    // Cancelling the order unlocks too.
    await saveUniform(deps(), parent, team, "r1", { number: "9" });
    expect(await row("r1")).toMatchObject({ orderNo: "20261020", locked: true });
    await db.pool.query("update uniform_vendor_sends set cancelled_by = 'Earl X', cancelled_at = now() where id = $1", [
      send.rows[0].id,
    ]);
    expect(await row("r1")).toMatchObject({ orderNo: null, locked: false });
  });
  it("Needs a uniform for a player already ordered: a new one goes in the next order", async () => {
    await saveUniform(deps(), parent, team, "r1", { number: "9", size: "YM" });
    const send = await db.pool.query<{ id: string }>(
      `insert into uniform_vendor_sends (org, order_no, sent_to, players, everyone, sent_by, sent_at)
       values ('thunder', '20261020', 'v@x.com', 1, false, 'Earl X', '2026-10-20T15:00:00Z') returning id::text`,
    );
    await db.pool.query(
      `insert into uniform_vendor_sent (send_id, team_id, registrant_id, team, gender, name, number, size)
       values ($1, $2, 'r1', '4G A', 'Girls', 'ZED', '9', 'YM')`,
      [send.rows[0].id, team],
    );
    const ava = async () => (await listUniforms(deps(), parent, team))!.find((r) => r.registrantId === "r1")!;
    expect(await ava()).toMatchObject({ orderNo: "20261020", lastOrderNo: "20261020", reorderBy: null, locked: true });
    expect(await setNeedsUniform(deps(), director, team, "r1", true)).toEqual({ ok: true, by: "Earl X" });
    expect(await ava()).toMatchObject({ orderNo: null, reorderBy: "Earl X", locked: false, size: "YM" });
    expect(await saveUniform(deps(), parent, team, "r1", { size: "YL" })).toMatchObject({ ok: true });
    // Unticked: back on the order as it was once the size matches again.
    expect(await setNeedsUniform(deps(), parent, team, "r1", false)).toMatchObject({ ok: true });
    await saveUniform(deps(), director, team, "r1", { size: "YM" });
    expect(await ava()).toMatchObject({ orderNo: "20261020", reorderBy: null, locked: true });
  });

  it("CourtUniforms step 2: a Spring player's Winter order counts as their last; the design date asks who hasn't ordered since; only offered sizes", async () => {
    await db.pool.query("update registrations set birthdate = '2016-05-01' where registrant_id = 'r1'");
    const spring = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x') returning id::text",
      )
    ).rows[0].id;
    const springTeam = (
      await db.pool.query<{ id: string }>(
        "insert into teams (name, gender, grades, grade_sort, level, created_by, program_id) values ('4G Spring', 'Girls', '{4}', 4, 'REC', 'x', $1) returning id::text",
        [spring],
      )
    ).rows[0].id;
    await db.pool.query("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550001', 'TeamParent', 'x')", [springTeam]);
    // Ava signed up for Spring (same name and birthdate, any case); Dee is new.
    const signup = async (first: string, last: string, birth: string) =>
      (
        await db.pool.query<{ id: string }>(
          `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email)
           values ($1, $2, $3, 'Girls', '4', $4, 'School', 'P', '4235550009', 'p@x.com') returning id::text`,
          [spring, first, last, birth],
        )
      ).rows[0].id;
    const ava = `tryout-${await signup("ava", "ZED", "2016-05-01")}`;
    const dee = `tryout-${await signup("Dee", "Ray", "2016-06-01")}`;
    for (const [id, first, last] of [[ava, "Ava", "Zed"], [dee, "Dee", "Ray"]])
      await db.pool.query(
        "insert into team_players (team_id, registrant_id, first_name, last_name, gender, grade, grade_sort, rostered_by, rostered_at) values ($1, $2, $3, $4, 'Girls', '4', 4, 'x', now())",
        [springTeam, id, first, last],
      );
    // Ava's Winter uniform went in an order on Oct 20.
    const send = await db.pool.query<{ id: string }>(
      `insert into uniform_vendor_sends (org, order_no, sent_to, players, everyone, sent_by, sent_at)
       values ('thunder', '20261020', 'v@x.com', 1, false, 'Earl X', '2026-10-20T15:00:00Z') returning id::text`,
    );
    await db.pool.query(
      "insert into uniform_vendor_sent (send_id, team_id, registrant_id, team, gender, name, number, size) values ($1, $2, 'r1', '4G A', 'Girls', 'ZED', '9', 'YM')",
      [send.rows[0].id, team],
    );
    const rows = async () => (await listUniforms(deps(), parent, springTeam))!;
    expect((await rows()).map((r) => [r.firstName, r.everOrderNo, r.everOrderedOn, r.everNumber, r.everSize, r.newDesign])).toEqual([
      ["Dee", null, null, null, null, false],
      ["Ava", "20261020", "2026-10-20", "9", "YM", false],
    ]);
    expect(await newDesignByTeam(db.pool)).toBeNull(); // no design date
    // A new design on Aug 1: Ava's order is after it; Dee never ordered.
    await db.pool.query("insert into uniform_settings (org, design_date, sizes, set_by) values ('thunder', '2026-08-01', '{YM,YL}', 'x')");
    expect((await rows()).map((r) => [r.firstName, r.newDesign])).toEqual([["Dee", true], ["Ava", false]]);
    // A new design on Nov 1: Ava's Oct 20 order is before it too.
    await db.pool.query("update uniform_settings set design_date = '2026-11-01'");
    expect((await rows()).map((r) => [r.firstName, r.newDesign])).toEqual([["Dee", true], ["Ava", true]]);
    const counts = (await newDesignByTeam(db.pool))!;
    expect(counts.designDate).toBe("2026-11-01");
    expect(counts.teams.find((t) => t.id === springTeam)).toMatchObject({ name: "4G Spring", players: 2 });
    // Dee got a uniform in a past Season's order brought in from its files (same name and birthdate): it counts.
    await db.pool.query(
      `insert into past_registrations (registrant_id, season, first_name, last_name, gender, birthdate, imported_by)
       values ('spring-2026-9', 'Spring 2026', 'DEE', 'ray', 'Girls', '2016-06-01', 'x')`,
    );
    const pastSend = await db.pool.query<{ id: string }>(
      `insert into uniform_vendor_sends (org, order_no, sent_to, players, everyone, sent_by, sent_at, past_season)
       values ('thunder', '20261105', 'order files', 1, false, 'Earl X (import)', '2026-11-05T17:00:00Z', 'Spring 2026') returning id::text`,
    );
    await db.pool.query(
      "insert into uniform_vendor_sent (send_id, team_id, registrant_id, team, gender, name, number, size) values ($1, -1, 'spring-2026-9', '4G Old', 'Girls', 'RAY', '3', 'YL')",
      [pastSend.rows[0].id],
    );
    expect((await rows()).map((r) => [r.firstName, r.everOrderNo, r.everNumber, r.newDesign])).toEqual([
      ["Dee", "20261105", "3", false],
      ["Ava", "20261020", "9", true],
    ]);
    expect((await newDesignByTeam(db.pool))!.teams.find((t) => t.id === springTeam)).toMatchObject({ players: 1 });
    await db.pool.query("delete from uniform_vendor_sends where id = $1", [pastSend.rows[0].id]);
    // Needs a uniform ticked for Dee: on its way, not counted.
    expect(await setNeedsUniform(deps(), director, springTeam, dee, true)).toMatchObject({ ok: true });
    expect((await newDesignByTeam(db.pool))!.teams.find((t) => t.id === springTeam)).toMatchObject({ players: 1 });
    // Only the sizes offered.
    expect(await saveUniform(deps(), parent, springTeam, dee, { size: "AXL" })).toMatchObject({ ok: false, message: expect.stringContaining("isn't one of the sizes offered") });
    expect(await saveUniform(deps(), parent, springTeam, dee, { size: "YL" })).toMatchObject({ ok: true });
  });

  it("CourtUniforms step 3: a parent answers Needs a uniform? for their own player (sizes offered, Season open), seen by the coach", async () => {
    const spring = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x') returning id::text",
      )
    ).rows[0].id;
    const springTeam = (
      await db.pool.query<{ id: string }>(
        "insert into teams (name, gender, grades, grade_sort, level, created_by, program_id) values ('4G Spring', 'Girls', '{4}', 4, 'REC', 'x', $1) returning id::text",
        [spring],
      )
    ).rows[0].id;
    await db.pool.query("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550001', 'TeamParent', 'x')", [springTeam]);
    const dee = `tryout-${
      (
        await db.pool.query<{ id: string }>(
          `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email)
           values ($1, 'Dee', 'Ray', 'Girls', '4', '2016-06-01', 'School', 'Pat X', '4235550009', 'pat@x.com') returning id::text`,
          [spring],
        )
      ).rows[0].id
    }`;
    await db.pool.query(
      "insert into team_players (team_id, registrant_id, first_name, last_name, gender, grade, grade_sort, rostered_by, rostered_at) values ($1, $2, 'Dee', 'Ray', 'Girls', '4', 4, 'x', now())",
      [springTeam, dee],
    );
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell, email) values ('5550009', 'Pat', 'X', '4235550009', 'pat@x.com')");
    await db.pool.query("insert into uniform_settings (org, sizes, set_by) values ('thunder', '{YM,YL}', 'x')");
    const pat = person("5550009", "Pat");
    const answer = (who: SessionUser, needs: boolean, size: string | null = null, number = "09", alt = "12") =>
      answerUniform(deps(), who, springTeam, dee, needs, size, { number, alt });
    // Eve already wears #9 on the team.
    await db.pool.query(
      "insert into team_players (team_id, registrant_id, first_name, last_name, gender, grade, grade_sort, rostered_by, rostered_at) values ($1, 'eve', 'Eve', 'Zz', 'Girls', '4', 4, 'x', now())",
      [springTeam],
    );
    await db.pool.query("insert into team_uniforms (team_id, registrant_id, number, updated_by, updated_at) values ($1, 'eve', '9', 'x', now())", [springTeam]);

    // Not their player, or their email isn't confirmed yet: refused.
    expect(await answer(stranger, true, "YM")).toMatchObject({ ok: false, message: "That player isn't on this team." });
    expect(await answer(pat, true, "YM")).toMatchObject({ ok: false, message: "That player isn't on this team." });
    await db.pool.query("update users set verified_email = 'pat@x.com' where coach_id = '5550009'");
    // A size that isn't offered, or none.
    expect(await answer(pat, true, "AXL")).toMatchObject({ ok: false, message: "Pick a size from the list." });
    expect(await answer(pat, true)).toMatchObject({ ok: false, message: "Pick a size." });
    // A number and a different alternate are needed.
    expect(await answer(pat, true, "YM", "", "12")).toMatchObject({ ok: false, message: "Pick a number, and an alternate in case it's taken." });
    expect(await answer(pat, true, "YM", "100", "12")).toMatchObject({ ok: false, message: "A uniform number is 0 to 99." });
    expect(await answer(pat, true, "YM", "07", "7")).toMatchObject({ ok: false, message: "The alternate needs to be a different number." });

    // Yes, YM: asked for like a coach's tick, with their size; the coach sees who and when.
    // No Uniform fee: Yes goes straight on the next order. #9 is taken (Eve), so the coach's Use hint is the alternate, #12;
    // the coach assigns the number (nothing is filled in by itself).
    expect(await answer(pat, true, "YM")).toEqual({ ok: true, by: "Pat X", pay: false });
    const row = async () => (await listUniforms(deps(), parent, springTeam))!.find((r) => r.registrantId === dee)!;
    expect(await row()).toMatchObject({
      ordered: true, neededBy: "Pat X", size: "YM", number: null, askedSize: "YM", askedNumber: "12", awaiting: false,
      parentAnswer: "yes", parentSize: "YM", parentNumber: "9", parentAlt: "12", parentBy: "Pat X",
    });
    const fam = (await familyTeams(deps(), "5550009"))!;
    expect(fam.teams.find((t) => t.id === springTeam)!.kids[0].uniform).toMatchObject({ answer: "yes", answerSize: "YM", answerNumber: "9", answerAlt: "12", asked: true, lastOrder: null, registered: false });

    // No: takes back their own ask.
    expect(await answer(pat, false)).toMatchObject({ ok: true });
    expect(await row()).toMatchObject({ ordered: false, neededBy: null, size: null, parentAnswer: "no", parentSize: null });

    // The Director's tick stays when the parent says No; the coach sees both.
    expect(await setNeedsUniform(deps(), director, springTeam, dee, true)).toMatchObject({ ok: true });
    expect(await answer(pat, false)).toMatchObject({ ok: true });
    expect(await row()).toMatchObject({ ordered: true, neededBy: "Earl X", parentAnswer: "no" });

    // The Season ended: no more answers.
    await db.pool.query("update player_programs set ends_on = '2027-05-01' where id = $1", [spring]);
    const later = { pool: db.pool, now: () => new Date("2027-05-02T12:00:00Z") };
    expect(await answerUniform(later, pat, springTeam, dee, true, "YL", { number: "5", alt: "6" })).toMatchObject({ ok: false, message: "That player isn't on this team." });
  });
});
