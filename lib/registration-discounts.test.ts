import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { createTestDb, grant } from "./testing/db";
import {
  addDiscountMember,
  canManageDiscounts,
  discountSettings,
  removeDiscountGroup,
  removeDiscountMember,
  removeDiscountTier,
  saveDiscountGroup,
  saveDiscountTier,
} from "./registration-discounts";

const person = (coachId: string, first: string): SessionUser => ({
  coachId,
  firstName: first,
  lastName: "X",
  isDirector: false,
  isCoach: false,
  requestPending: false,
  hasThunderRole: true,
});

describe("Registration discounts (settings)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  const deps = () => ({ pool: db.pool, now: () => new Date("2027-01-05T15:00:00Z") });
  const owner = person("5550001", "Ow");
  const director = person("5550002", "Di"); // a Director without Programs
  const other = person("5550003", "Th"); // Thunder's Owner

  beforeEach(async () => {
    await db.reset();
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('5550001','Ow','X','4235550001'), ('5550002','Di','X','4235550002'), ('5550003','Th','X','4235550003')",
    );
    await db.pool.query("insert into org_features (org, feature, source, turned_on_by) values ('scenic-city', 'programs', 'setup', 'test') on conflict do nothing");
    await grant(db.pool, "5550001 scenic-city Owner", "5550002 scenic-city Director", "5550003 thunder Owner");
  });

  it("only the organization's Owners and Directors of Programs change discounts", async () => {
    expect(await canManageDiscounts(db.pool, owner, "scenic-city")).toBe(true);
    expect(await canManageDiscounts(db.pool, director, "scenic-city")).toBe(false);
    expect(await canManageDiscounts(db.pool, other, "scenic-city")).toBe(false);
    expect(await canManageDiscounts(db.pool, { ...owner, actingBy: { coachId: "5550009", name: "Staff X" } }, "scenic-city")).toBe(false);
    expect(await saveDiscountTier(deps(), other, "scenic-city", { minTeams: "3", percent: "10" })).toMatchObject({ ok: false });
    expect(await saveDiscountGroup(deps(), director, "scenic-city", { name: "Partners", percent: "20" })).toMatchObject({ ok: false });
    expect((await discountSettings(db.pool, "scenic-city")).tiers).toEqual([]);
  });

  it("saves team-count tiers, sorted, with who set them; the same count changes its percent", async () => {
    expect(await saveDiscountTier(deps(), owner, "scenic-city", { minTeams: "5", percent: "15" })).toEqual({ ok: true });
    expect(await saveDiscountTier(deps(), owner, "scenic-city", { minTeams: "3", percent: "10%" })).toEqual({ ok: true });
    expect(await saveDiscountTier(deps(), owner, "scenic-city", { minTeams: "3", percent: "12" })).toEqual({ ok: true });
    const { tiers } = await discountSettings(db.pool, "scenic-city");
    expect(tiers.map((t) => [t.minTeams, t.percent, t.setBy])).toEqual([
      [3, 12, "Ow X"],
      [5, 15, "Ow X"],
    ]);
    expect(await removeDiscountTier(deps(), owner, "scenic-city", tiers[0].id)).toEqual({ ok: true });
    expect((await discountSettings(db.pool, "scenic-city")).tiers).toHaveLength(1);
  });

  it("checks tier and group input on the server", async () => {
    for (const bad of [{ minTeams: "1", percent: "10" }, { minTeams: "3", percent: "0" }, { minTeams: "3", percent: "101" }, { minTeams: "x", percent: "10" }])
      expect(await saveDiscountTier(deps(), owner, "scenic-city", bad)).toMatchObject({ ok: false });
    expect(await saveDiscountGroup(deps(), owner, "scenic-city", { name: "  ", percent: "20" })).toMatchObject({ ok: false });
    expect(await saveDiscountGroup(deps(), owner, "scenic-city", { name: "x".repeat(61), percent: "20" })).toMatchObject({ ok: false });
    expect(await saveDiscountGroup(deps(), owner, "scenic-city", { name: "Partners", percent: "-5" })).toMatchObject({ ok: false });
  });

  it("groups: add, rename, members (one group each, never itself), remove", async () => {
    expect(await saveDiscountGroup(deps(), owner, "scenic-city", { name: "Partners", percent: "20" })).toEqual({ ok: true });
    expect(await saveDiscountGroup(deps(), owner, "scenic-city", { name: "Friends", percent: "10" })).toEqual({ ok: true });
    expect(await saveDiscountGroup(deps(), owner, "scenic-city", { name: "partners", percent: "5" })).toMatchObject({ ok: false });
    let s = await discountSettings(db.pool, "scenic-city");
    expect(s.groups.map((g) => g.name)).toEqual(["Friends", "Partners"]);
    const [friends, partners] = s.groups;
    expect(s.orgChoices.map((o) => o.slug)).toContain("thunder");
    expect(s.orgChoices.map((o) => o.slug)).not.toContain("scenic-city");

    expect(await addDiscountMember(deps(), owner, "scenic-city", partners.id, "scenic-city")).toMatchObject({ ok: false });
    expect(await addDiscountMember(deps(), owner, "scenic-city", partners.id, "no-such-org")).toMatchObject({ ok: false });
    expect(await addDiscountMember(deps(), owner, "scenic-city", partners.id, "thunder")).toEqual({ ok: true });
    s = await discountSettings(db.pool, "scenic-city");
    expect(s.groups.find((g) => g.id === partners.id)?.members).toMatchObject([{ org: "thunder", addedBy: "Ow X" }]);
    expect(s.orgChoices.map((o) => o.slug)).not.toContain("thunder");

    // Into another group: moved, not in both.
    expect(await addDiscountMember(deps(), owner, "scenic-city", friends.id, "thunder")).toEqual({ ok: true });
    s = await discountSettings(db.pool, "scenic-city");
    expect(s.groups.map((g) => g.members.length)).toEqual([1, 0]);

    expect(await saveDiscountGroup(deps(), owner, "scenic-city", { id: friends.id, name: "Close friends", percent: "25" })).toEqual({ ok: true });
    expect((await discountSettings(db.pool, "scenic-city")).groups[0]).toMatchObject({ name: "Close friends", percent: 25 });

    expect(await removeDiscountMember(deps(), owner, "scenic-city", "thunder")).toEqual({ ok: true });
    expect(await removeDiscountGroup(deps(), owner, "scenic-city", partners.id)).toEqual({ ok: true });
    expect((await discountSettings(db.pool, "scenic-city")).groups.map((g) => g.name)).toEqual(["Close friends"]);
  });

  it("an organization can't touch another's groups", async () => {
    await saveDiscountGroup(deps(), owner, "scenic-city", { name: "Partners", percent: "20" });
    const [g] = (await discountSettings(db.pool, "scenic-city")).groups;
    await db.pool.query("insert into org_features (org, feature, source, turned_on_by) values ('thunder', 'programs', 'setup', 'test') on conflict do nothing");
    expect(await removeDiscountGroup(deps(), other, "thunder", g.id)).toMatchObject({ ok: false });
    expect(await addDiscountMember(deps(), other, "thunder", g.id, "scenic-city")).toMatchObject({ ok: false });
    expect((await discountSettings(db.pool, "scenic-city")).groups).toHaveLength(1);
  });
});
