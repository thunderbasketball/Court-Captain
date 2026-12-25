import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { addParent, familyPlayers, hasFamilyPlayers, registerPlayer, savePlayer } from "./family-players";
import { createTestDb } from "./testing/db";
import { WAIVERS } from "./waivers";

describe("Family accounts: players and tryout registration", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const now = new Date("2027-01-05T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });
  const pat = { coachId: "5550101", firstName: "Pat", lastName: "Ward" } as never;
  const lee = { coachId: "5550909", firstName: "Lee", lastName: "Hill" } as never;
  let program = "";
  const kid = {
    firstName: "Max",
    lastName: "Ward",
    birthdate: "2017-03-04",
    gender: "Boys",
    grade: "4",
    school: "East Ridge Elementary",
    street: "123 Main St.",
    city: "Chattanooga",
    state: "tn",
    zip: "37412",
    medical: "",
    role: "Mother",
  };
  const sign = { coachInterest: "none", waivers: WAIVERS.map((w) => w.key), signature: "Pat Ward", playerSignature: "Max Ward" };

  beforeEach(async () => {
    await db.reset();
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell, email, verified_email) values
         ('5550101', 'Pat', 'Ward', '4235550101', 'pat@example.com', 'pat@example.com'),
         ('5550909', 'Lee', 'Hill', '4235550909', 'lee@example.com', null)`,
    );
    program = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, name, reg_opens, created_by, tryouts) values ('thunder', 'Spring 2027', '2026-12-01', 'x', true) returning id::text",
      )
    ).rows[0].id;
    for (const at of ["2027-01-17T18:00:00Z", "2027-01-24T18:00:00Z"])
      await db.pool.query(
        `insert into events (name, kind, starts_at, location, genders, grades, created_by, program_id, signup_opens, signup_closes)
         values ('Tryouts – Boys 3rd–4th', 'Tryouts', $1, 'Action Church', '{Boys}', '{3,4}', 'x', $2, '2026-12-01', '2027-01-17')`,
        [at, program],
      );
  });

  it("adds a player to the parent's account; only that family sees and edits them", async () => {
    expect(await savePlayer(deps(), pat, "thunder", { ...kid, role: "Uncle" })).toMatchObject({ ok: false });
    expect(await savePlayer(deps(), pat, "thunder", { ...kid, zip: "1" })).toEqual({ ok: false, message: "Enter the 5-digit ZIP code." });
    const r = await savePlayer(deps(), pat, "thunder", kid);
    expect(r).toMatchObject({ ok: true });
    const id = (r as { id: string }).id;
    expect(await familyPlayers(db.pool, "thunder", "4235550101", program)).toEqual([
      expect.objectContaining({ id, first: "Max", grade: "4", state: "TN", role: "Mother", fromTeamSnap: false, tryout: null }),
    ]);
    expect(await familyPlayers(db.pool, "thunder", "4235550909", program)).toEqual([]);
    // Another parent can't edit them, nor add the same child again.
    expect(await savePlayer(deps(), lee, "thunder", { ...kid, id, school: "X School" })).toEqual({ ok: false, message: "That player isn't on your account." });
    expect(await savePlayer(deps(), lee, "thunder", kid)).toMatchObject({ ok: false, message: expect.stringContaining("already on a family") });
    expect(await savePlayer(deps(), pat, "thunder", { ...kid, id, grade: "3" })).toMatchObject({ ok: true, id });
    // Viewing as someone changes nothing.
    expect(await savePlayer(deps(), { ...(pat as object), actingBy: { coachId: "1", name: "A" } } as never, "thunder", kid)).toMatchObject({ ok: false });
  });

  it("lists TeamSnap players; saving one makes it a family player, with the other parent on it", async () => {
    await db.pool.query(
      `insert into registrations (registrant_id, registration_id, first_name, last_name, gender, grade, grade_sort, birthdate, program, raw, imported_at, imported_by,
                                  parent1_cell, parent2_cell, address, city, state, zip)
       values ('r1', 'r1', 'Max', 'Ward', 'Boys', '4', 4, '2017-03-04', 'Winter', '{}', now(), 'x', '4235550101', '4235550202', '9 Oak Rd', 'Hixson', 'TN', '37343')`,
    );
    const list = await familyPlayers(db.pool, "thunder", "4235550101", program);
    expect(list).toEqual([expect.objectContaining({ id: "reg-r1", fromTeamSnap: true, street: "9 Oak Rd", school: null, otherParents: ["4235550202"] })]);
    // Someone else's registration can't be taken.
    expect(await savePlayer(deps(), lee, "thunder", { ...kid, id: "reg-r1" })).toEqual({ ok: false, message: "That player isn't on your account." });
    const r = await savePlayer(deps(), pat, "thunder", { ...kid, id: "reg-r1" });
    expect(r).toMatchObject({ ok: true });
    expect(await familyPlayers(db.pool, "thunder", "4235550101", program)).toEqual([
      expect.objectContaining({ id: (r as { id: string }).id, fromTeamSnap: true, school: "East Ridge Elementary", otherParents: ["4235550202"] }),
    ]);
    // The 2nd parent sees them too.
    expect(await familyPlayers(db.pool, "thunder", "4235550202", program)).toHaveLength(1);
  });

  it("registers a family player for every tryout of their grade, with all the waivers", async () => {
    const id = ((await savePlayer(deps(), pat, "thunder", kid)) as { id: string }).id;
    expect(await registerPlayer(deps(), pat, { programId: program, playerId: id, parent2Cell: "", ...sign, waivers: ["liability"] })).toMatchObject({ ok: false });
    expect(await registerPlayer(deps(), lee, { programId: program, playerId: id, parent2Cell: "", ...sign })).toEqual({
      ok: false,
      message: "That player isn't on your account.",
    });
    expect(await registerPlayer(deps(), pat, { programId: program, playerId: id, parent2Cell: "(423) 555-0303", ...sign, source: "grok" })).toMatchObject({
      ok: true,
      dates: [expect.anything(), expect.anything()],
    });
    const s = await db.pool.query(
      "select parent_name, parent_role, parent_email, street, family_player_id::text as fp, email_verified_at is not null as verified, parent2_cell, source from tryout_signups",
    );
    expect(s.rows).toEqual([
      { parent_name: "Pat Ward", parent_role: "Mother", parent_email: "pat@example.com", street: "123 Main St.", fp: id, verified: true, parent2_cell: "4235550303", source: "grok" },
    ]);
    const list = await familyPlayers(db.pool, "thunder", "4235550101", program);
    expect(list[0].tryout?.dates).toHaveLength(2);
    expect(list[0].otherParents).toEqual(["4235550303"]); // the 2nd parent is on the player now
    expect((await db.pool.query("select count(*)::int as n from tryout_waivers")).rows[0].n).toBe(WAIVERS.length);
    // Updating starts from what was signed: every waiver, the names typed and the coaching answer.
    expect(list[0].tryout?.signed).toMatchObject({ name: sign.signature, player: sign.playerSignature });
    expect([...(list[0].tryout?.signed?.waivers ?? [])].sort()).toEqual(WAIVERS.map((w) => w.key).sort());
    expect(list[0].tryout?.coach).toBe(sign.coachInterest);
  });

  it("+ Add a parent: only a parent on the player; the new parent sees them and counts as family", async () => {
    const id = ((await savePlayer(deps(), pat, "thunder", kid)) as { id: string }).id;
    expect(await hasFamilyPlayers(db.pool, "5550101", "thunder")).toBe(true);
    expect(await hasFamilyPlayers(db.pool, "5550909", "thunder")).toBe(false);
    expect(await addParent(deps(), lee, "thunder", id, "4235550303", "Father")).toEqual({ ok: false, message: "That player isn't on your account." });
    expect(await addParent(deps(), pat, "thunder", id, "4235550101", "")).toEqual({ ok: false, message: "That's your own cell." });
    expect(await addParent(deps(), pat, "thunder", id, "12", "")).toMatchObject({ ok: false });
    expect(await addParent(deps(), pat, "thunder", id, "(423) 555-0909", "Father")).toEqual({ ok: true });
    expect(await hasFamilyPlayers(db.pool, "5550909", "thunder")).toBe(true);
    expect((await familyPlayers(db.pool, "thunder", "4235550101", null))[0].parents).toEqual([{ cell: "4235550909", role: "Father", name: "Lee Hill" }]);
    // Lee can edit them now, as their Father.
    expect(await savePlayer(deps(), lee, "thunder", { ...kid, id, role: "Father" })).toMatchObject({ ok: true, id });
  });
});
