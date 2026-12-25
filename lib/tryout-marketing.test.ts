import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, grant } from "./testing/db";
import { cleanSource, countClick, currentTryoutSeason, signupSources, sourceCounts, tryoutFeed } from "./tryout-marketing";

describe("tryout marketing", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  const now = new Date("2027-01-05T15:00:00Z");
  let prog = "";
  beforeEach(async () => {
    await db.reset();
    prog = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by, tryouts) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x', true) returning id::text",
      )
    ).rows[0].id;
    await db.pool.query(
      `insert into events (org, kind, name, starts_at, location, genders, grades, program_id, created_by)
       values ('thunder', 'Tryouts', 'Girls 4-6', '2027-01-16T15:00:00Z', 'Action Church', '{Girls}', '{4,5,6}', $1, 'x')`,
      [prog],
    );
    await db.pool.query(
      `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email, source)
       values ($1, 'Ava', 'Y', 'Girls', '4', '2016-05-01', 'School', 'Sam Y', '4235550006', 'sam@example.com', 'grok'),
              ($1, 'Bea', 'Y', 'Girls', '5', '2015-05-01', 'School', 'Sam Y', '4235550006', 'sam@example.com', null)`,
      [prog],
    );
  });

  it("the tryout page's sources chart: staff only; active sign-ups, withdrawn and opens per link", async () => {
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Dee', 'Rector', '4235550001'), ('5550002', 'Pat', 'Parent', '4235550002')");
    await grant(db.pool, "5550001 thunder Director");
    await countClick(db.pool, prog, "grok", now);
    await countClick(db.pool, prog, "grok", now);
    await db.pool.query("update tryout_signups set withdrawn_at = now() where first_name = 'Bea'");
    expect(await signupSources(db.pool, { coachId: "5550002" }, prog)).toBeNull();
    expect(await signupSources(db.pool, null, prog)).toBeNull();
    expect(await signupSources(db.pool, { coachId: "5550001" }, prog)).toEqual([
      { source: "grok", signups: 1, withdrawn: 0, opens: 2 },
      { source: "direct", signups: 0, withdrawn: 1, opens: 0 },
    ]);
  });

  it("a tracked link counts its opens per source, only for a Season with tryouts; odd sources aren't kept", async () => {
    expect(cleanSource(" Grok ")).toBe("grok");
    expect(cleanSource("=cmd()")).toBeNull();
    expect(cleanSource("a".repeat(25))).toBeNull();
    expect(await countClick(db.pool, prog, "grok", now)).toBe(true);
    expect(await countClick(db.pool, prog, "grok", now)).toBe(true);
    expect(await countClick(db.pool, prog, "facebook", now)).toBe(true);
    expect(await countClick(db.pool, prog, "<script>", now)).toBe(true); // opens the page, not counted
    expect(await countClick(db.pool, "999", "grok", now)).toBe(false);
    expect(await sourceCounts(db.pool, prog)).toEqual([
      { source: "grok", opens: 2, signups: 1 },
      { source: "direct", opens: 0, signups: 1 },
      { source: "facebook", opens: 1, signups: 0 },
    ]);
  });

  it("the public feed: the open tryouts, the tagged link and ready posts; no player or family details", async () => {
    const f = (await tryoutFeed(db.pool, prog, now, "https://court-captain.com", "grok"))!;
    expect(f.signup_url).toBe(`https://court-captain.com/t/${prog}/grok`);
    expect(f.tryouts).toMatchObject([{ who: "Girls 4th–6th grade", location: "Action Church", date: "2027-01-16" }]);
    expect(f.tryouts[0].when).toContain("Saturday, January 16");
    expect(f.posts[0]).toContain(`Girls 4th–6th grade, Saturday, January 16 at 10:00 AM at Action Church. Free. Register: https://court-captain.com/t/${prog}/grok`);
    const text = JSON.stringify(f);
    for (const secret of ["Ava", "Sam", "4235550006", "sam@example.com"]) expect(text).not.toContain(secret);
    expect((await tryoutFeed(db.pool, prog, now, "https://court-captain.com", null))!.signup_url).toBe(`https://court-captain.com/tryouts/${prog}`);
    expect(await tryoutFeed(db.pool, "999", now, "https://court-captain.com", null)).toBeNull();
  });

  it("one link for every season: an organization's current tryouts, then its next Season with tryouts", async () => {
    expect(await currentTryoutSeason(db.pool, "thunder", now)).toBe(prog);
    expect(await currentTryoutSeason(db.pool, prog, now)).toBe(prog); // a Season id stays as is
    expect(await currentTryoutSeason(db.pool, "scenic-city", now)).toBeNull();
    expect(await currentTryoutSeason(db.pool, "Bad Slug!", now)).toBeNull();
    // After Spring's tryouts: the next Season with tryouts still to start.
    const fall = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by, tryouts) values ('thunder', 'Season', 'Fall 2027', '2027-06-01', '2027-08-01', 'x', true) returning id::text",
      )
    ).rows[0].id;
    expect(await currentTryoutSeason(db.pool, "thunder", new Date("2027-04-01T12:00:00Z"))).toBe(fall);
  });
});
