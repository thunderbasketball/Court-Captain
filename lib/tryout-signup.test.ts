import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { signUpForTryout, tryoutPage, tryoutSignups } from "./tryout-signup";
import { createTestDb } from "./testing/db";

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
    parentName: "Pat Ward",
    parentCell: "(423) 555-0101",
    parentEmail: "pat@example.com",
    medical: "",
    coachInterest: "assistant",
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
    expect(await signUpForTryout(deps(), { ...base, programId: program, eventId: boys34 })).toMatchObject({ ok: true, changed: false, where: "Action Church" });
    const att = () => db.pool.query("select event_id::text as e, first_name, grade from event_attendees order by event_id");
    expect((await att()).rows).toEqual([{ e: boys34, first_name: "Max", grade: "4" }]);
    const list = await tryoutSignups(db.pool, program);
    expect(list).toEqual([expect.objectContaining({ name: "Max Ward", cell: "4235550101", coach: "assistant", medical: null })]);
    // Again (another grade's tryout this time is refused: Girls 4th isn't for Boys); same player, now 3rd grade.
    expect(await signUpForTryout(deps(), { ...base, programId: program, eventId: girls4 })).toEqual({ ok: false, message: "Pick a tryout for that grade." });
    expect(await signUpForTryout(deps(), { ...base, lastName: "ward", grade: "3", programId: program, eventId: boys34 })).toMatchObject({ ok: true, changed: true });
    expect((await att()).rows).toEqual([{ e: boys34, first_name: "Max", grade: "3" }]);
    expect(await tryoutSignups(db.pool, program)).toHaveLength(1);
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
