import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Mail } from "./email";
import { byDivision, byFacility, contactPage, recentPackets, runPacket, scoresheets } from "./backup-packet";
import type { GameDay } from "./org-game-days";
import { createTestDb } from "./testing/db";

const now = new Date("2026-12-01T05:00:00Z");
const game = (id: string, gym: string, starts: string, home: string, away: string, division = "Boys 2nd–3rd") => ({
  id, starts, gym, court: "Main", home, away, homeId: null, awayId: null, day: "2026-12-05", group: "3rd Boys REC", division, gender: division.split(" ")[0], grade: 3, low: 2,
});
const day: GameDay = {
  day: "2026-12-05",
  leagues: ["Winter"],
  gyms: [],
  atGyms: [game("1", "B Gym", "10:00", "Hawks", "Owls"), game("2", "A Gym", "09:00", "<b>Bad</b>", "Storm")],
  ours: [game("1", "B Gym", "10:00", "Hawks", "Owls"), game("2", "A Gym", "09:00", "<b>Bad</b>", "Storm", "Coed K–1st")],
  waiting: 3,
  played: false,
};

describe("Game Day backup packet", () => {
  it("printable pages: each gym or division in order, by time; names escaped; says what isn't published", () => {
    const f = byFacility(day, now);
    expect(f.indexOf("A Gym")).toBeLessThan(f.indexOf("B Gym"));
    expect(f).toContain("&lt;b&gt;Bad&lt;/b&gt;");
    expect(f).not.toContain("<b>Bad</b>");
    expect(f).toContain("3 not published yet");
    expect(f).toContain("@page{size:8.5in 11in");
    const d = byDivision(day, now);
    expect(d.indexOf("Coed K–1st")).toBeLessThan(d.indexOf("Boys 2nd–3rd")); // Coed before Boys at the same grade
    const s = scoresheets("2026-12-05", [{ gym: "A Gym", sheets: [{ id: "1", league: "Winter", division: "Boys 2nd–3rd", date: "2026-12-05", starts: "09:00", minutes: 55, gym: "A Gym", court: "Main", address: null, home: { name: "Hawks", coach: "Cal", players: [{ jersey: "4", name: "Ann <x>" }] }, away: null, officials: [] }] }], now);
    expect(s.match(/class="page sheet/g)?.length).toBe(1);
    expect(s).toContain("Ann &lt;x&gt;");
    expect(s).toContain("Away: TBD");
    const c = contactPage(day, [{ team: "Hawks", division: "Boys 2nd–3rd", low: 2, gender: "Boys", people: [{ name: "Cal Coach", role: "Head coach", cell: "4235550010", email: "cal@x.test" }] }], now);
    expect(c).toContain("(423) 555-0010");
  });

  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("no Game Day this week: nothing emailed, and that's recorded for the CourtCaptain page", async () => {
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell, email) values ('9913694', 'Dee', 'X', '4239913694', 'dee@x.test')");
    await db.pool.query("insert into platform_admins (coach_id, role, granted_by) values ('9913694', 'Owner', 't')");
    const sent: Mail[] = [];
    const r = await runPacket({ pool: db.pool, now: () => now, mail: async (m) => void sent.push(m) }, "nightly");
    expect(r).toMatchObject({ sent: [], days: [], problem: expect.stringContaining("No Scenic City Game Day") });
    expect(sent).toEqual([]);
    expect((await recentPackets(db.pool))[0]).toMatchObject({ how: "nightly", sent_to: [], problem: expect.stringContaining("No Scenic City Game Day") });
  }, 60_000);
});
