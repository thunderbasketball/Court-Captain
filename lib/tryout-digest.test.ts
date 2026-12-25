import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Mail } from "./email";
import { createTestDb, grant } from "./testing/db";
import { runTryoutDigest } from "./tryout-digest";

describe("daily tryout summary", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  let sent: Mail[] = [];
  const run = (iso: string) => runTryoutDigest({ pool: db.pool, now: () => new Date(iso), send: async (m) => void sent.push(m), appUrl: "https://x.test" });
  let prog = "";
  const signup = (first: string, at: string, source: string | null, withdrawn: string | null = null) =>
    db.pool.query(
      `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email, created_at, source, withdrawn_at)
       values ($1, $2, 'Ray', 'Girls', '4', '2016-05-01', 'School', 'Mo Ray', '4235550001', 'mo@example.com', $3, $4, $5)`,
      [prog, first, at, source, withdrawn],
    );

  beforeEach(async () => {
    await db.reset();
    sent = [];
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell, email) values ('5550003','Di','Rector','4235550003','di@example.com'), ('5550004','Ow','Ner','4235550004','ow@example.com')`,
    );
    await grant(db.pool, "5550003 thunder Director");
    await grant(db.pool, "5550004 thunder Owner");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550003', 'thunder', 'players', 'x')");
    prog = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by, tryouts) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x', true) returning id::text",
      )
    ).rows[0].id;
  });

  it("emails the Director of Programs once a day, from 7 AM Eastern, with the day's sign-ups and withdrawals", async () => {
    // Jan 20 7 AM Eastern = 12:00 UTC; the window is Jan 19 12:00 UTC to Jan 20 12:00 UTC.
    await signup("Ava", "2027-01-19T15:00:00Z", "facebook");
    await signup("Bea", "2027-01-20T11:00:00Z", null);
    await signup("Cal", "2027-01-18T15:00:00Z", "x", "2027-01-19T20:00:00Z"); // old sign-up, withdrew in the window
    await signup("Dee", "2027-01-20T13:00:00Z", "email"); // after 7 AM: tomorrow's summary
    expect(await run("2027-01-20T11:30:00Z")).toEqual({ sent: 0 }); // 6:30 AM: not yet
    expect(await run("2027-01-20T12:15:00Z")).toEqual({ sent: 1 });
    expect(sent).toHaveLength(1);
    const m = sent[0];
    expect(m.to).toBe("di@example.com"); // the Director of Programs, not the Owner
    expect(m.subject).toBe("Spring 2027 tryouts: 2 new, 1 withdrew");
    expect(m.text).toContain("- Ava Ray: Girls 4th grade (via facebook)");
    expect(m.text).toContain("- Bea Ray: Girls 4th grade\n");
    expect(m.text).toContain("Withdrew (1):\n- Cal Ray");
    expect(m.text).not.toContain("Dee");
    expect(m.text).toContain("Now 3 signed up (1 withdrawn).");
    // Later runs the same day send nothing more.
    expect(await run("2027-01-20T16:00:00Z")).toEqual({ sent: 0 });
    expect(sent).toHaveLength(1);
  });

  it("sends nothing on a day without sign-ups, and goes to Owners when there's no Director of Programs", async () => {
    expect(await run("2027-01-20T12:15:00Z")).toEqual({ sent: 0 });
    await db.pool.query("delete from director_areas");
    await signup("Ava", "2027-01-20T15:00:00Z", null);
    expect(await run("2027-01-21T12:15:00Z")).toEqual({ sent: 1 });
    expect(sent.map((m) => m.to)).toEqual(["ow@example.com"]);
  });
});
