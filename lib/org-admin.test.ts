import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { userContexts } from "./contexts";
import { getSessionUser } from "./auth/service";
import { sha256 } from "./auth/crypto";
import { addGym } from "./practice/admin";
import { addPlayers } from "./rosters";
import {
  directorAreas,
  directorRoles,
  directorsPanel,
  hasArea,
  hasDirectors,
  isOrgAdmin,
  orgAreas,
  orgHasArea,
  setAdmin,
  setDirectorRoleActive,
  setDirectorAreas,
  setOwner,
  addPersonFor,
} from "./org-admin";
import { cancelOwnerRemoval, decideOwnerRemoval, myOwnerRemovals, requestOwnerRemoval } from "./owner-removal";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string, firstName: string, isDirector = false): SessionUser => ({
  coachId,
  firstName,
  lastName: "X",
  isDirector,
  isCoach: false,
  requestPending: false,
  hasThunderRole: isDirector,
});
const ada = person("5550001", "Ada", true); // Thunder Admin
const bo = person("5550002", "Bo", true); // Thunder Director (not Admin)
const cy = person("5550003", "Cy");

describe("Admins and Director areas", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  const deps = () => ({ pool: db.pool, now: () => new Date("2026-10-31T12:00:00Z") });
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  beforeEach(async () => {
    await db.reset();
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values
         ('5550001', 'Ada', 'X', '4235550001'), ('5550002', 'Bo', 'X', '4235550002'), ('5550003', 'Cy', 'X', '4235550003')`,
    );
    await grant(
      db.pool,
      "5550001 thunder Admin",
      "5550001 thunder Director",
      "5550002 thunder Director",
      "5550003 thunder Request",
    );
  });

  it("offers only the areas whose features the organization has", async () => {
    expect((await orgAreas(db.pool, "thunder")).map((a) => a.key)).toEqual([
      "teams",
      "players",
      "uniforms",
      "facilities",
      "practices", // Development: open gyms, tryouts & trainings too
      "support",
      "scores", // Scores: an organization with gyms (practice) or Leagues
      "gate", // Gate Staff: the same
    ]);
    expect((await orgAreas(db.pool, "scenic-city")).map((a) => a.key)).toEqual([
      "teams",
      "facilities",
      "programs",
      "scheduling",
      "support",
      "scores",
      "gate",
    ]);
  });

  it("Admins have every area; Directors only theirs", async () => {
    expect(await isOrgAdmin(db.pool, ada.coachId, "thunder")).toBe(true);
    expect(await isOrgAdmin(db.pool, ada.coachId, "scenic-city")).toBe(false);
    expect(await directorAreas(db.pool, ada.coachId, "thunder")).toEqual([
      "teams",
      "players",
      "uniforms",
      "facilities",
      "practices",
      "support",
      "scores",
      "gate",
    ]);
    expect(await directorAreas(db.pool, bo.coachId, "thunder")).toEqual([]);
    expect(await setDirectorAreas(deps(), ada, "thunder", bo.coachId, ["practices", "players", "players"])).toEqual({ ok: true });
    expect(await directorAreas(db.pool, bo.coachId, "thunder")).toEqual(["players", "practices"]);
  });

  it("an Admin adds a Director with areas (clears their Request), changes them, and removes them", async () => {
    expect(await setDirectorAreas(deps(), ada, "thunder", cy.coachId, ["facilities"])).toEqual({ ok: true });
    const roles = async () =>
      (
        await db.pool.query<{ role: string }>(
          "select role from org_roles where coach_id = '5550003' and org = 'thunder' order by role",
        )
      ).rows.map((r) => r.role);
    expect(await roles()).toEqual(["Director"]);
    const who = await db.pool.query("select granted_by from director_areas where coach_id = '5550003'");
    expect(who.rows).toEqual([{ granted_by: "Ada X" }]);

    const panel = await directorsPanel(deps(), ada, "thunder");
    expect(panel!.directors.map((d) => `${d.name}:${d.admin}:${d.areas.join("+")}`)).toEqual([
      "Ada X:true:",
      "Bo X:false:",
      "Cy X:false:facilities",
    ]);
    expect(panel!.options).toEqual([]);

    expect(await setDirectorAreas(deps(), ada, "thunder", cy.coachId, [])).toEqual({ ok: true });
    expect(await roles()).toEqual([]);
    expect(await directorAreas(db.pool, cy.coachId, "thunder")).toEqual([]);
  });

  it("every organization has Directors for the staff roles its features bring; a role its features don't bring is refused", async () => {
    await db.pool.query("delete from organizations where slug = 'east-ridge'");
    await db.pool.query("insert into organizations (slug, name, short_name, kind) values ('east-ridge', 'East Ridge', 'ER', 'Organization')");
    await db.pool.query(
      "insert into org_role_types (org, role) values ('east-ridge', 'Owner'), ('east-ridge', 'Admin'), ('east-ridge', 'Director'), ('east-ridge', 'Request') on conflict do nothing",
    );
    await grant(db.pool, "5550001 east-ridge Admin", "5550001 east-ridge Director");
    expect(await hasDirectors(db.pool, "east-ridge")).toBe(true); // Teams and Support come with every organization
    expect((await directorsPanel(deps(), ada, "east-ridge"))!.directorsOn).toBe(true);
    expect(await setDirectorAreas(deps(), ada, "east-ridge", cy.coachId, ["programs"])).toMatchObject({ ok: false, message: expect.stringContaining("doesn't have that area") });
    expect(await setDirectorAreas(deps(), ada, "east-ridge", cy.coachId, ["teams"])).toEqual({ ok: true });
    await db.pool.query("insert into org_features (org, feature, source, turned_on_by) values ('east-ridge', 'court-teams', 'setup', 'test')");
    expect(await setDirectorAreas(deps(), ada, "east-ridge", cy.coachId, ["programs"])).toEqual({ ok: true });
    await db.pool.query("delete from org_features where org = 'east-ridge'");
    expect(await setDirectorAreas(deps(), ada, "east-ridge", cy.coachId, [])).toEqual({ ok: true }); // removing still works
    expect(await hasDirectors(db.pool, "thunder")).toBe(true);
  });

  it("only that organization's Admins can, and not on Admins or areas it doesn't offer", async () => {
    expect(await directorsPanel(deps(), bo, "thunder")).toBeNull();
    expect(await setDirectorAreas(deps(), bo, "thunder", cy.coachId, ["players"])).toEqual({
      ok: false,
      message: "Only a Thunder Admin can do that.",
    });
    expect(await setDirectorAreas(deps(), ada, "scenic-city", cy.coachId, ["teams"])).toMatchObject({ ok: false });
    expect(await setDirectorAreas(deps(), ada, "thunder", ada.coachId, [])).toEqual({
      ok: false,
      message: "Owners have every role.",
    });
    expect(await setDirectorAreas(deps(), ada, "thunder", cy.coachId, ["officials"])).toEqual({
      ok: false,
      message: "Thunder doesn't have that area.",
    });
    expect(await setDirectorAreas(deps(), ada, "thunder", cy.coachId, ["rockets"])).toMatchObject({ ok: false });
    expect(await setDirectorAreas(deps(), ada, "thunder", "nobody", ["players"])).toMatchObject({ ok: false });
  });

  it("an Admin's Director chip says Admin", async () => {
    expect((await userContexts(db.pool, ada)).find((c) => c.key === "director")?.label).toBe("Admin");
    expect((await userContexts(db.pool, bo)).find((c) => c.key === "director")?.label).toBe("Director");
  });

  it("the session carries Thunder areas, read fresh each request, and they limit what a Director can do", async () => {
    const now = new Date("2026-10-31T12:00:00Z");
    for (const [token, id] of [
      ["t-ada", "5550001"],
      ["t-bo", "5550002"],
    ])
      await db.pool.query(
        "insert into sessions (token_hash, coach_id, created_at, expires_at) values ($1, $2, $3, $3::timestamptz + interval '1 day')",
        [sha256(token), id, now],
      );
    const session = async (token: string) => (await getSessionUser({ ...deps(), sendEmail: async () => {} }, token))!;
    expect((await session("t-ada")).thunderAreas).toEqual([
      "teams",
      "players",
      "uniforms",
      "facilities",
      "practices",
      "programs",
      "scheduling",
      "officials",
      "assign",
      "support",
      "centers",
      "scores",
      "gate",
    ]);
    expect((await session("t-bo")).thunderAreas).toEqual([]);

    await setDirectorAreas(deps(), ada, "thunder", bo.coachId, ["facilities"]);
    const boNow = await session("t-bo");
    expect(boNow.thunderAreas).toEqual(["facilities"]);
    expect(hasArea(boNow, "facilities")).toBe(true);
    expect(hasArea(boNow, "teams", "players")).toBe(false);
    expect(hasArea({ ...boNow, isDirector: false }, "facilities")).toBe(false);

    // Facilities: can add a gym; can't change rosters.
    expect(await addGym(deps(), boNow, { name: "North Gym", courts: ["A", "B"] })).toMatchObject({ ok: true });
    expect(await addPlayers(deps(), boNow, "1", ["r1"])).toEqual({
      ok: false,
      message: "Only a Director of Programs can change rosters.",
    });
    expect(await addGym(deps(), await session("t-ada"), { name: "South Gym", courts: ["A"] })).toMatchObject({ ok: true });
  });

  it("Owners and Admins make Admins; only Owners take Admin away; an Owner's Admin stays", async () => {
    await grant(db.pool, "5550001 thunder Owner");
    expect(await setAdmin(deps(), bo, "thunder", cy.coachId, true)).toEqual({
      ok: false,
      message: "Only a Thunder Owner or Admin can do that.",
    });
    expect(await setAdmin(deps(), ada, "thunder", cy.coachId, true)).toEqual({ ok: true });
    // An Admin makes another Admin, but can't take Admin away.
    expect(await setAdmin(deps(), cy, "thunder", bo.coachId, true)).toEqual({ ok: true });
    expect(await setAdmin(deps(), cy, "thunder", bo.coachId, false)).toEqual({ ok: false, message: "Only a Thunder Owner can do that." });
    const roles = async () =>
      (
        await db.pool.query<{ role: string }>(
          "select role from org_roles where coach_id = '5550003' and org = 'thunder' order by role",
        )
      ).rows.map((r) => r.role);
    expect((await directorsPanel(deps(), ada, "thunder"))!.canManageAdmins).toBe(true);
    expect((await directorsPanel(deps(), bo, "thunder"))!.canManageAdmins).toBe(false); // an Admin: staff tools, not Owners

    expect(await setAdmin(deps(), ada, "thunder", cy.coachId, false)).toEqual({ ok: true });
    expect(await roles()).not.toContain("Admin");
    expect(await roles()).toContain("Director");
    expect(await setAdmin(deps(), ada, "thunder", ada.coachId, false)).toEqual({
      ok: false,
      message: "Owners are always Admins.",
    });
    expect((await userContexts(db.pool, ada)).find((c) => c.key === "director")?.label).toBe("Owner");
  });

  it("Owners add other Owners (also Admin and Director) and remove them at once; at least one Owner stays", async () => {
    await grant(db.pool, "5550001 thunder Owner", "5550002 thunder Admin");
    expect(await setOwner(deps(), bo, "thunder", cy.coachId, true)).toEqual({
      ok: false,
      message: "Only a Thunder Owner can do that.",
    });
    expect((await directorsPanel(deps(), ada, "thunder"))!.ownerOptions.map((o) => o.name)).toEqual(["Bo X", "Cy X"]);
    expect(await setOwner(deps(), ada, "thunder", cy.coachId, true)).toEqual({ ok: true });
    const roles = async (id: string) =>
      (
        await db.pool.query<{ role: string }>(
          "select role from org_roles where coach_id = $1 and org = 'thunder' order by role",
          [id],
        )
      ).rows.map((r) => r.role);
    expect(await roles("5550003")).toEqual(["Admin", "Director", "Owner"]); // Request cleared
    // An Admin can't remove an Owner.
    expect(await setOwner(deps(), bo, "thunder", ada.coachId, false)).toMatchObject({ ok: false });
    // (The older ask-and-approve requests still answer as before.)
    await db.pool.query("update users set email = coach_id || '@example.com'");
    const mail: { to: string; subject: string; text: string }[] = [];
    const d = { ...deps(), sendEmail: async (to: string, subject: string, text: string) => void mail.push({ to, subject, text }) };
    const ask = (who: SessionUser, id: string) => requestOwnerRemoval(d, who, "thunder", id, "https://app.test");
    expect(await ask(bo, ada.coachId)).toMatchObject({ ok: false }); // Owners only
    expect(await ask(cy, bo.coachId)).toEqual({ ok: false, message: "They aren't an Owner of this organization." });
    expect(await ask(cy, cy.coachId)).toMatchObject({ ok: false }); // yourself: no approval
    expect(await ask(cy, ada.coachId)).toEqual({ ok: true, emailed: true });
    expect(mail).toHaveLength(1);
    expect(mail[0].to).toBe("5550001@example.com");
    expect(mail[0].text).toContain("https://app.test/switch?org=thunder");
    expect(await ask(cy, ada.coachId)).toMatchObject({ ok: false }); // already waiting
    expect(await roles("5550001")).toContain("Owner"); // still one
    const [w] = await myOwnerRemovals(db.pool, ada.coachId);
    expect(w).toMatchObject({ org: "thunder", requestedBy: "Cy X" });
    expect((await directorsPanel(deps(), cy, "thunder"))!.directors.find((x) => x.id === ada.coachId)).toMatchObject({ removal: w.id });

    // Only they answer; only an Owner cancels.
    expect(await decideOwnerRemoval(d, cy, w.id, true)).toMatchObject({ ok: false });
    expect(await cancelOwnerRemoval(deps(), bo, w.id)).toMatchObject({ ok: false });
    expect(await decideOwnerRemoval(d, ada, w.id, false)).toEqual({ ok: true });
    expect(await roles("5550001")).toContain("Owner");
    expect(mail[1]).toMatchObject({ to: "5550003@example.com", subject: expect.stringContaining("declined") });

    // Asked again and cancelled: it can't be answered. Asked again and approved: Admin goes with Owner (Director stays).
    expect(await ask(cy, ada.coachId)).toMatchObject({ ok: true });
    const [w2] = await myOwnerRemovals(db.pool, ada.coachId);
    expect(await cancelOwnerRemoval(deps(), cy, w2.id)).toEqual({ ok: true });
    expect(await decideOwnerRemoval(d, ada, w2.id, true)).toEqual({ ok: false, message: "That was already answered." });
    expect(await ask(cy, ada.coachId)).toMatchObject({ ok: true });
    const [w3] = await myOwnerRemovals(db.pool, ada.coachId);
    expect(await decideOwnerRemoval(d, ada, w3.id, true)).toEqual({ ok: true });
    expect(await roles("5550001")).toEqual(["Director"]);
    expect(await myOwnerRemovals(db.pool, ada.coachId)).toEqual([]);

    // Removing another Owner takes effect at once (no approval).
    expect(await setOwner(deps(), cy, "thunder", bo.coachId, true)).toEqual({ ok: true });
    expect(await setOwner(deps(), cy, "thunder", bo.coachId, false)).toEqual({ ok: true });
    expect(await roles("5550002")).not.toContain("Owner");
    // The last Owner can't go.
    expect(await setOwner(deps(), cy, "thunder", cy.coachId, false)).toEqual({
      ok: false,
      message: "Thunder needs at least one Owner.",
    });
  });

  it("Admins add a new person (found by cell, or a login made) to give a role", async () => {
    expect(await addPersonFor(deps(), bo, "thunder", { first: "Nia", last: "New", cell: "4235550055" })).toMatchObject({
      ok: false,
    });
    expect(await addPersonFor(deps(), ada, "thunder", { first: "Nia", last: "", cell: "4235550055" })).toMatchObject({
      ok: false,
    });
    expect(await addPersonFor(deps(), ada, "thunder", { first: "Nia", last: "New", cell: "(423) 555-0055" })).toEqual({
      ok: true,
      coachId: "5550055",
      name: "Nia New",
      newLogin: true,
    });
    expect(await addPersonFor(deps(), ada, "thunder", { first: "Nia", last: "New", cell: "4235550055" })).toMatchObject({
      newLogin: false,
    });
    expect(await setDirectorAreas(deps(), ada, "thunder", "5550055", ["teams"])).toEqual({ ok: true });
  });

  it("Director roles come with features; an Admin switches one off: not offered, no access, kept on record for when it's back", async () => {
    const groups = (await directorRoles(db.pool, ada, "thunder"))!;
    expect(groups.map((g) => [g.feature, g.roles.map((r) => r.key)])).toContainEqual(["Every organization", ["support"]]);
    expect(groups.flatMap((g) => g.roles.map((r) => r.key)).sort()).toEqual(
      ["facilities", "gate", "players", "practices", "scores", "support", "teams", "uniforms"].sort(),
    );
    expect(await directorRoles(db.pool, bo, "thunder")).toBeNull(); // Admins only
    await setDirectorAreas(deps(), ada, "thunder", bo.coachId, ["players", "uniforms"]);
    expect(await setDirectorRoleActive(deps(), bo, "thunder", "uniforms", false)).toMatchObject({ ok: false });
    expect(await setDirectorRoleActive(deps(), ada, "thunder", "scheduling", false)).toMatchObject({ ok: false }); // not its feature
    expect(await setDirectorRoleActive(deps(), ada, "thunder", "uniforms", false)).toEqual({ ok: true });
    expect((await orgAreas(db.pool, "thunder")).map((a) => a.key)).not.toContain("uniforms");
    expect(await orgHasArea(db.pool, bo.coachId, "thunder", "uniforms")).toBe(false);
    expect(await orgHasArea(db.pool, ada.coachId, "thunder", "uniforms")).toBe(true); // Admins cover every role
    expect(await directorAreas(db.pool, bo.coachId, "thunder")).toEqual(["players"]);
    expect(await setDirectorAreas(deps(), ada, "thunder", bo.coachId, ["uniforms"])).toMatchObject({ ok: false }); // not offered
    // Editing Bo's roles keeps the switched-off one on record.
    expect(await setDirectorAreas(deps(), ada, "thunder", bo.coachId, ["players", "practices"])).toEqual({ ok: true });
    expect((await directorRoles(db.pool, ada, "thunder"))!.flatMap((g) => g.roles).find((r) => r.key === "uniforms")).toMatchObject({
      active: false,
      holders: 1,
    });
    expect(await setDirectorRoleActive(deps(), ada, "thunder", "uniforms", true)).toEqual({ ok: true });
    expect(await directorAreas(db.pool, bo.coachId, "thunder")).toEqual(["players", "uniforms", "practices"]);
  });
});
