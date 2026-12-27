import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { createTestDb, grant } from "./testing/db";
import { publicAbout } from "./public-about";
import { savePublicProfile } from "./public-profile";

describe("the public page's About", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  const now = new Date("2027-01-05T15:00:00Z");
  beforeEach(async () => {
    await db.reset();
  });

  it("nothing to say: nothing shown; then its words, links and each open registration, tracked as public", async () => {
    expect(await publicAbout(db.pool, "thunder", now)).toBeNull();
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Ada', 'X', '4235550001')");
    await grant(db.pool, "5550001 thunder Admin");
    await savePublicProfile({ pool: db.pool, now: () => now }, { coachId: "5550001", firstName: "Ada", lastName: "X" } as SessionUser, "thunder", {
      tagline: "Building players",
      about: "We play in Chattanooga.",
      links: { facebook: "https://facebook.com/thunder", email: "info@thunder.org" },
    });
    // A Season with a tryout open for sign-up.
    const prog = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by, tryouts) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x', true) returning id::text",
      )
    ).rows[0].id;
    await db.pool.query(
      `insert into events (org, kind, name, starts_at, location, genders, grades, program_id, created_by)
       values ('thunder', 'Tryouts', 'Girls 4-6', '2027-01-16T15:00:00Z', 'Action Church', '{Girls}', '{4,5,6}', $1, 'x')`,
      [prog],
    );
    expect(await publicAbout(db.pool, "thunder", now)).toEqual({
      tagline: "Building players",
      about: "We play in Chattanooga.",
      links: [
        { kind: "facebook", label: "Facebook", href: "https://facebook.com/thunder" },
        { kind: "email", label: "Email", href: "mailto:info@thunder.org" },
      ],
      register: [{ label: "Spring 2027 tryouts: register a player", detail: "Free sign-up", href: `/t/${prog}/public` }],
      photos: [],
    });
    // Scenic City (team registration): each event open now, by its name link.
    await db.pool.query(
      "insert into scenic_programs (kind, name, starts_on, ends_on, reg_opens, reg_closes, created_by, updated_by) values ('Tournament', 'SC March Shootout', '2027-03-13', '2027-03-14', '2026-12-01', '2027-03-08', 't', 't'), ('Tournament', 'Later', '2027-06-13', '2027-06-14', '2027-04-01', '2027-06-08', 't', 't')",
    );
    expect((await publicAbout(db.pool, "scenic-city", now))?.register).toEqual([
      { label: "SC March Shootout: register a team", detail: "Mar 13–Mar 14 · register by Mar 8", href: "/r/2027-SC-March-Shootout/public" },
    ]);
  }, 60_000);
});
