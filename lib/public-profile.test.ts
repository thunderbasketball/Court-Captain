import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { createTestDb, grant } from "./testing/db";
import { cleanLink, getPublicProfile, savePublicProfile } from "./public-profile";

describe("public page details", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  const now = new Date("2027-01-05T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });
  const who = (coachId: string, firstName: string) => ({ coachId, firstName, lastName: "X" }) as SessionUser;
  beforeEach(async () => {
    await db.reset();
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Ada', 'X', '4235550001'), ('5550002', 'Bo', 'X', '4235550002')");
    await grant(db.pool, "5550001 thunder Admin");
    await grant(db.pool, "5550002 thunder Director");
  });

  it("Owners and Admins save a tagline, About and links, checked on the server; who and when are kept", async () => {
    expect(await getPublicProfile(db.pool, "thunder")).toMatchObject({ tagline: "", about: "", links: {}, updatedBy: null });
    // A Director (not Owner or Admin) can't.
    expect(await savePublicProfile(deps(), who("5550002", "Bo"), "thunder", { tagline: "Hi" })).toMatchObject({ ok: false });
    // Checked: length, formula starts, links on the right site.
    expect(await savePublicProfile(deps(), who("5550001", "Ada"), "thunder", { tagline: "x".repeat(81) })).toMatchObject({ ok: false, message: expect.stringMatching(/80/) });
    expect(await savePublicProfile(deps(), who("5550001", "Ada"), "thunder", { tagline: "=HYPERLINK()" })).toMatchObject({ ok: false });
    expect(await savePublicProfile(deps(), who("5550001", "Ada"), "thunder", { about: "a".repeat(1501) })).toMatchObject({ ok: false });
    expect(await savePublicProfile(deps(), who("5550001", "Ada"), "thunder", { links: { facebook: "https://evil.example/fb" } })).toMatchObject({
      ok: false,
      message: "Facebook: use a Facebook address.",
    });
    expect(await savePublicProfile(deps(), who("5550001", "Ada"), "thunder", { links: { website: "javascript:alert(1)" } })).toMatchObject({ ok: false });
    expect(await savePublicProfile(deps(), who("5550001", "Ada"), "thunder", { links: { email: "not-an-email" } })).toMatchObject({ ok: false });
    expect(
      await savePublicProfile(deps(), who("5550001", "Ada"), "thunder", {
        tagline: "  Building   players and people  ",
        about: "Line one\r\n\r\n\r\n\r\nLine two  ",
        links: { website: "thunderbball.org", facebook: "https://www.facebook.com/thunder", email: "Info@Thunderbball.org", x: "" },
      }),
    ).toEqual({ ok: true });
    expect(await getPublicProfile(db.pool, "thunder")).toEqual({
      tagline: "Building players and people",
      about: "Line one\n\nLine two",
      links: { website: "https://thunderbball.org/", facebook: "https://www.facebook.com/thunder", email: "info@thunderbball.org" },
      updatedBy: "Ada X",
      updatedAt: now,
    });
    // Saved again with everything blank: all off.
    expect(await savePublicProfile(deps(), who("5550001", "Ada"), "thunder", { tagline: "", about: "", links: {} })).toEqual({ ok: true });
    expect(await getPublicProfile(db.pool, "thunder")).toMatchObject({ tagline: "", about: "", links: {} });
  }, 60_000);

  it("links: http becomes https; YouTube and X short addresses work", () => {
    expect(cleanLink("website", "http://example.org/a")).toEqual({ value: "https://example.org/a" });
    expect(cleanLink("youtube", "youtu.be/abc")).toEqual({ value: "https://youtu.be/abc" });
    expect(cleanLink("x", "https://twitter.com/club")).toEqual({ value: "https://twitter.com/club" });
    expect(cleanLink("website", "https://user:pw@example.org")).toMatchObject({ error: expect.any(String) });
  });
});
