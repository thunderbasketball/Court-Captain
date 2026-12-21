import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { signUpForTryout, tryoutPage, tryoutSignups } from "./tryout-signup";
import { createTestDb } from "./testing/db";
import { WAIVERS } from "./waivers";
import { signDueWaivers, waiversDue } from "./waivers-due";

describe("Tryout registration (public form, one link per Season)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const now = new Date("2027-01-05T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });
  let program = "";
  let boys34 = "";
  let girls4 = "";
  const base = {
    gender: "Boys",
    grade: "4",
    firstName: "Max",
    lastName: "Ward",
    birthdate: "2017-03-04",
    school: "East Ridge Elementary",
    parentFirst: "Pat",
    parentLast: "Ward",
    parentRole: "Mother",
    street: "123 Main St. #4",
    city: "Chattanooga",
    state: "tn",
    zip: "37412",
    parentCell: "(423) 555-0101",
    parentEmail: "pat@example.com",
    medical: "",
    coachInterest: "assistant",
    waivers: WAIVERS.map((w) => w.key),
    signature: "Pat Ward",
    playerSignature: "Max Ward",
  };

  beforeEach(async () => {
    await db.reset();
    program = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, name, reg_opens, created_by, tryouts) values ('thunder', 'Spring 2027', '2026-12-01', 'x', true) returning id::text",
      )
    ).rows[0].id;
    const ev = async (name: string, genders: string[], grades: string[], at: string, closes = "2027-01-17") =>
      (
        await db.pool.query<{ id: string }>(
          `insert into events (name, kind, starts_at, location, genders, grades, created_by, program_id, signup_opens, signup_closes)
           values ($1, 'Tryouts', $2, 'Action Church', $3, $4, 'x', $5, '2026-12-01', $6) returning id::text`,
          [name, at, genders, grades, program, closes],
        )
      ).rows[0].id;
    boys34 = await ev("Tryouts – Boys 3rd–4th Grade", ["Boys"], ["3", "4"], "2027-01-17T18:00:00Z");
    girls4 = await ev("Tryouts – Girls 4th Grade", ["Girls"], ["4"], "2027-01-17T19:30:00Z");
    await ev("Tryouts – Boys 5th Grade (closed)", ["Boys"], ["5"], "2027-01-17T21:00:00Z", "2027-01-04");
  });

  it("shows the Season's tryouts open for sign-up; none for a Season without Tryouts", async () => {
    const p = (await tryoutPage(db.pool, program, now))!;
    expect(p).toMatchObject({ programName: "Spring 2027", org: "thunder" });
    expect(p.tryouts.map((t) => t.id)).toEqual([boys34, girls4]); // the closed one isn't offered
    await db.pool.query("update player_programs set tryouts = false where id = $1", [program]);
    expect(await tryoutPage(db.pool, program, now)).toBeNull();
    expect(await tryoutPage(db.pool, "x", now)).toBeNull();
  });

  it("signs a player up onto that tryout's check-in list; the same player again changes it, not a second one", async () => {
    // A 2nd Boys 3rd–4th tryout: they're signed up for both (Earl, Dec 21: players attend every tryout of their grade).
    const second = (
      await db.pool.query<{ id: string }>(
        `insert into events (name, kind, starts_at, location, genders, grades, created_by, program_id, signup_opens, signup_closes)
         values ('Tryouts 2 – Boys 3rd–4th', 'Tryouts', '2027-01-24T18:00:00Z', 'Action Church', '{Boys}', '{3,4}', 'x', $1, '2026-12-01', '2027-01-24') returning id::text`,
        [program],
      )
    ).rows[0].id;
    expect(await signUpForTryout(deps(), { ...base, programId: program })).toMatchObject({
      ok: true,
      changed: false,
      dates: [
        { when: expect.stringContaining("January 17"), where: "Action Church" },
        { when: expect.stringContaining("January 24"), where: "Action Church" },
      ],
    });
    const att = () => db.pool.query("select event_id::text as e, first_name, grade from event_attendees order by event_id");
    expect((await att()).rows).toEqual([
      { e: boys34, first_name: "Max", grade: "4" },
      { e: second, first_name: "Max", grade: "4" },
    ]);
    const list = await tryoutSignups(db.pool, program);
    expect(list).toEqual([expect.objectContaining({ name: "Max Ward", cell: "4235550101", coach: "assistant", medical: null })]);
    // A grade with no open tryout is refused (Boys 5th's has closed); same player again, now 3rd grade: changed.
    expect(await signUpForTryout(deps(), { ...base, grade: "5", programId: program })).toEqual({ ok: false, message: "No tryouts are open for that grade." });
    expect(await signUpForTryout(deps(), { ...base, lastName: "ward", grade: "3", programId: program })).toMatchObject({ ok: true, changed: true });
    expect((await att()).rows).toEqual([
      { e: boys34, first_name: "Max", grade: "3" },
      { e: second, first_name: "Max", grade: "3" },
    ]);
    // Now a girl in 4th: off the Boys tryouts, on the Girls 4th one.
    expect(await signUpForTryout(deps(), { ...base, gender: "Girls", programId: program })).toMatchObject({ ok: true, changed: true });
    expect((await att()).rows).toEqual([{ e: girls4, first_name: "Max", grade: "4" }]);
    expect(await tryoutSignups(db.pool, program)).toHaveLength(1);
    // The waivers: signed once each (signing again under the same words adds nothing), with the typed name.
    const w = await db.pool.query("select kind, waiver, version, signer_cell, signed_name from tryout_waivers order by kind, waiver");
    expect(w.rows).toEqual(
      [...WAIVERS]
        .sort((a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key))
        .map((x) => ({ kind: x.kind, waiver: x.key, version: x.version, signer_cell: "4235550101", signed_name: "Pat Ward" })),
    );
  });

  it("checks the parent's names, role and the player's address; saves them", async () => {
    const ok = { ...base, programId: program };
    expect(await signUpForTryout(deps(), { ...ok, parentLast: "" })).toEqual({ ok: false, message: "Enter the parent's first and last name." });
    expect(await signUpForTryout(deps(), { ...ok, parentRole: "Uncle" })).toMatchObject({ ok: false, message: expect.stringContaining("Pick your relationship") });
    expect(await signUpForTryout(deps(), { ...ok, street: "=HYPERLINK()" })).toEqual({ ok: false, message: "Enter the player's street address." });
    expect(await signUpForTryout(deps(), { ...ok, state: "Tenn" })).toEqual({ ok: false, message: "Enter the state as 2 letters (like TN)." });
    expect(await signUpForTryout(deps(), { ...ok, zip: "374" })).toEqual({ ok: false, message: "Enter the 5-digit ZIP code." });
    expect(await signUpForTryout(deps(), ok)).toMatchObject({ ok: true });
    const r = await db.pool.query("select parent_name, parent_first, parent_last, parent_role, street, city, state, zip from tryout_signups");
    expect(r.rows).toEqual([
      { parent_name: "Pat Ward", parent_first: "Pat", parent_last: "Ward", parent_role: "Mother", street: "123 Main St. #4", city: "Chattanooga", state: "TN", zip: "37412" },
    ]);
  });

  it("needs every waiver agreed to and signed", async () => {
    const ok = { ...base, programId: program, eventId: boys34 };
    expect(await signUpForTryout(deps(), { ...ok, waivers: WAIVERS.map((w) => w.key).filter((k) => k !== "media") })).toEqual({
      ok: false,
      message: "Agree to the Photo and media release to register.",
    });
    expect(await signUpForTryout(deps(), { ...ok, waivers: "liability" })).toMatchObject({ ok: false });
    expect(await signUpForTryout(deps(), { ...ok, playerSignature: "" })).toEqual({
      ok: false,
      message: "The player types their name to agree to the Player Expectations.",
    });
    expect(await signUpForTryout(deps(), { ...ok, signature: " " })).toEqual({ ok: false, message: "Type your full name to sign the waivers." });
    expect(await signUpForTryout(deps(), { ...ok, signature: "=cmd()" })).toEqual({ ok: false, message: "Type your full name to sign the waivers." });
    expect((await db.pool.query("select count(*)::int as n from tryout_signups")).rows[0].n).toBe(0);
  });

  it("a 2nd parent signs their own parent waivers at login; the player's are already done", async () => {
    const ok = { ...base, programId: program, eventId: boys34 };
    expect(await signUpForTryout(deps(), { ...ok, parent2Cell: "555-0202" })).toEqual({
      ok: false,
      message: "Enter the 2nd parent's 10-digit cell (or leave it blank).",
    });
    expect(await signUpForTryout(deps(), { ...ok, parent2Cell: "4235550101" })).toEqual({
      ok: false,
      message: "The 2nd parent's cell is the same as yours.",
    });
    expect(await signUpForTryout(deps(), { ...ok, parent2Cell: "423-555-0202" })).toMatchObject({ ok: true });
    const user = (id: string, cell: string) =>
      db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ($1, 'P', $1, $2)", [id, cell]);
    await user("5550101", "4235550101");
    await user("5550202", "4235550202");
    await user("5550303", "4235550303");
    expect(await waiversDue(db.pool, "5550101")).toBeNull(); // parent 1 signed everything on the form
    expect(await waiversDue(db.pool, "5550303")).toBeNull(); // nobody's parent
    const due = (await waiversDue(db.pool, "5550202"))!;
    expect(due.players).toEqual([
      { signupId: expect.any(String), player: "Max Ward", program: "Spring 2027", org: "thunder", waivers: WAIVERS.filter((w) => w.kind === "parent").map((w) => w.key) },
    ]);
    const viewer = { coachId: "5550202", firstName: "Sam", lastName: "Ward" } as never;
    expect(await signDueWaivers(deps(), viewer, { waivers: ["parent-conduct"], signature: "Sam Ward" })).toEqual({
      ok: false,
      message: "Agree to the Fees and refund policy, Communication consent to finish.",
    });
    expect(await signDueWaivers(deps(), viewer, { waivers: WAIVERS.map((w) => w.key), signature: "=x" })).toEqual({ ok: false, message: "Type your full name to sign." });
    expect(await signDueWaivers(deps(), { ...(viewer as object), actingBy: { coachId: "1", name: "D" } } as never, { waivers: [], signature: "Sam Ward" })).toMatchObject({ ok: false });
    expect(await signDueWaivers(deps(), viewer, { waivers: WAIVERS.map((w) => w.key), signature: "Sam Ward" })).toEqual({ ok: true });
    expect(await waiversDue(db.pool, "5550202")).toBeNull();
    const signed = await db.pool.query("select kind, signer_cell, signed_name from tryout_waivers where signer_cell = '4235550202'");
    expect(signed.rows).toHaveLength(3);
    // The player's own name is on the Player Expectations only.
    const pn = await db.pool.query("select waiver, player_name from tryout_waivers where signer_cell = '4235550101' and player_name is not null");
    expect(pn.rows).toEqual([{ waiver: "player-conduct", player_name: "Max Ward" }]);
    expect(signed.rows.every((r) => r.kind === "parent" && r.signed_name === "Sam Ward")).toBe(true);
    // New words for a player waiver: due again for both parents, once for the player (whoever signs it first).
    await db.pool.query("update tryout_waivers set version = 'old' where waiver in ('concussion', 'player-conduct')");
    expect((await waiversDue(db.pool, "5550101"))!.players[0].waivers).toEqual(["player-conduct", "concussion"]);
    expect((await waiversDue(db.pool, "5550202"))!.players[0].waivers).toEqual(["player-conduct", "concussion"]);
    expect(await signDueWaivers(deps(), viewer, { waivers: ["player-conduct", "concussion"], signature: "Sam Ward" })).toEqual({
      ok: false,
      message: "The player types their name to agree to the Player Expectations.",
    });
    expect(await signDueWaivers(deps(), viewer, { waivers: ["player-conduct", "concussion"], signature: "Sam Ward", playerSignature: "Max Ward" })).toEqual({ ok: true });
    expect(await waiversDue(db.pool, "5550101")).toBeNull();
  });

  it("checks everything on the server", async () => {
    const ok = { ...base, programId: program, eventId: boys34 };
    const no = async (x: object, message: string) => expect(await signUpForTryout(deps(), { ...ok, ...x })).toEqual({ ok: false, message });
    await no({ firstName: "=HYPERLINK(1)" }, "Enter the player's first and last name (letters only).");
    await no({ birthdate: "2026-01-01" }, "Check the player's birthdate.");
    await no({ parentCell: "555" }, "Enter the parent's 10-digit cell number.");
    await no({ parentEmail: "=x@y.com" }, "Enter the parent's email.");
    await no({ coachInterest: "maybe" }, "Tell us if you'd like to coach.");
    await no({ school: "" }, "Enter the player's school.");
    await no({ programId: "999" }, "This tryout registration isn't open.");
    // Medical notes starting like a formula are kept as text.
    expect(await signUpForTryout(deps(), { ...ok, medical: "=peanuts" })).toMatchObject({ ok: true });
    expect((await tryoutSignups(db.pool, program))[0].medical).toBe("'=peanuts");
  });
});
