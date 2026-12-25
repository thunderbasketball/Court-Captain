import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { createTestDb, grant } from "./testing/db";
import { addTournament, approveTournament, canPlay, creditsOf, listTournaments, removeTournament, tournamentRole, updateTournament } from "./tournaments";

const person = (coachId: string, first: string): SessionUser => ({
  coachId,
  firstName: first,
  lastName: "X",
  isDirector: false,
  isCoach: false,
  requestPending: false,
  hasThunderRole: true,
});

describe("CourtCredit tournaments", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  const deps = () => ({ pool: db.pool, now: () => new Date("2027-01-05T15:00:00Z") });
  const staff = person("5550001", "Di");
  const coach = person("5550002", "Co");
  const nobody = person("5550003", "No");
  const base = { name: "Apache Memorial", startsOn: "2027-03-06", location: "Atlanta, GA", level: "Regional", boysGrades: ["5", "6"], girlsGrades: [], fee: "300" };

  beforeEach(async () => {
    await db.reset();
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('5550001','Di','X','4235550001'), ('5550002','Co','X','4235550002'), ('5550003','No','X','4235550003')",
    );
    await grant(db.pool, "5550001 thunder Director");
    await grant(db.pool, "5550002 thunder Coach");
  });

  it("knows who manages, who suggests, and who can't", async () => {
    expect(await tournamentRole(db.pool, staff, "thunder")).toBe("manage");
    expect(await tournamentRole(db.pool, coach, "thunder")).toBe("suggest");
    expect(await tournamentRole(db.pool, nobody, "thunder")).toBeNull();
    expect(await addTournament(deps(), nobody, "thunder", base)).toMatchObject({ ok: false });
  });

  it("staff add an approved tournament: end defaults to 2 days later, credits are fee ÷ 100", async () => {
    expect(await addTournament(deps(), staff, "thunder", base)).toMatchObject({ ok: true, status: "approved" });
    const [t] = await listTournaments(db.pool, coach, "thunder");
    expect(t).toMatchObject({ name: "Apache Memorial", startsOn: "2027-03-06", endsOn: "2027-03-08", level: "Regional", boysGrades: ["5", "6"], girlsGrades: [], credits: 3, status: "approved", addedBy: "Di X" });
    expect(creditsOf(32500)).toBe(3.25);
  });

  it("checks the input on the server", async () => {
    const bad = async (over: object) => (await addTournament(deps(), staff, "thunder", { ...base, ...over })).ok;
    expect(await bad({ name: "=HYPERLINK()" })).toBe(false);
    expect(await bad({ level: "Elite" })).toBe(false);
    expect(await bad({ boysGrades: [], girlsGrades: [] })).toBe(false);
    expect(await bad({ fee: "abc" })).toBe(false);
    expect(await bad({ endsOn: "2027-03-01" })).toBe(false);
    expect(await bad({ link: "not a link" })).toBe(false);
    expect(await addTournament(deps(), staff, "thunder", { ...base, link: "www.example.com/event" })).toMatchObject({ ok: true });
    const [t] = await listTournaments(db.pool, staff, "thunder");
    expect(t.link).toBe("https://www.example.com/event");
  });

  it("a coach's suggestion waits for approval; only staff see others' and approve; the coach can take back their own", async () => {
    await addTournament(deps(), staff, "thunder", base);
    const r = await addTournament(deps(), coach, "thunder", { ...base, name: "Spring Shootout", startsOn: "2027-03-20", girlsGrades: ["4"] });
    expect(r).toMatchObject({ ok: true, status: "pending" });
    const id = (r as { id: string }).id;
    expect((await listTournaments(db.pool, staff, "thunder")).map((t) => [t.name, t.status])).toEqual([
      ["Apache Memorial", "approved"],
      ["Spring Shootout", "pending"],
    ]);
    expect(await approveTournament(deps(), coach, "thunder", id)).toMatchObject({ ok: false });
    expect(await updateTournament(deps(), coach, "thunder", id, base)).toMatchObject({ ok: false });
    expect(await approveTournament(deps(), staff, "thunder", id)).toMatchObject({ ok: true });
    expect(await removeTournament(deps(), coach, "thunder", id)).toMatchObject({ ok: false }); // approved now: staff only
    const again = (await addTournament(deps(), coach, "thunder", { ...base, name: "Hoop Fest", startsOn: "2027-04-10" })) as { id: string };
    expect(await removeTournament(deps(), coach, "thunder", again.id)).toMatchObject({ ok: true });
    expect(await removeTournament(deps(), staff, "thunder", id)).toMatchObject({ ok: true });
  });

  it("warns about a similar name that weekend until it's confirmed as a different event", async () => {
    await addTournament(deps(), staff, "thunder", base);
    const r = await addTournament(deps(), staff, "thunder", { ...base, name: "Apache Memorial Classic", startsOn: "2027-03-07" });
    expect(r).toMatchObject({ ok: false, similar: "Apache Memorial" });
    expect(await addTournament(deps(), staff, "thunder", { ...base, name: "Apache Memorial Classic", startsOn: "2027-03-07", confirmDifferent: true })).toMatchObject({ ok: true });
    expect(await addTournament(deps(), staff, "thunder", { ...base, startsOn: "2027-04-10" })).toMatchObject({ ok: true }); // another weekend
  });

  it("keeps each organization's list its own", async () => {
    await addTournament(deps(), staff, "thunder", base);
    await grant(db.pool, "5550003 scenic-city Director");
    expect(await listTournaments(db.pool, nobody, "scenic-city")).toEqual([]);
  });

  it("National plays every level, Regional plays Regional and Local, Local plays Local, with the gender at the grade", () => {
    const t = (level: "Local" | "Regional" | "National") => ({ level, boysGrades: ["5"], girlsGrades: ["6"] });
    expect(canPlay({ level: "National", gender: "Boys", grade: "5" }, t("Local"))).toBe(true);
    expect(canPlay({ level: "National", gender: "Boys", grade: "5" }, t("National"))).toBe(true);
    expect(canPlay({ level: "Regional", gender: "Boys", grade: "5" }, t("Regional"))).toBe(true);
    expect(canPlay({ level: "Regional", gender: "Boys", grade: "5" }, t("National"))).toBe(false);
    expect(canPlay({ level: "Local", gender: "Boys", grade: "5" }, t("Regional"))).toBe(false);
    expect(canPlay({ level: "Local", gender: "Girls", grade: "6" }, t("Local"))).toBe(true);
    expect(canPlay({ level: "Local", gender: "Girls", grade: "5" }, t("Local"))).toBe(false); // Girls are 6th only
    expect(canPlay({ level: "Local", gender: "Boys", grade: "6" }, t("Local"))).toBe(false);
    expect(canPlay({ level: null, gender: "Boys", grade: "5" }, t("Local"))).toBe(false);
  });
});
