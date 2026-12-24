// 👁 Visible to on an organization's Home cards (Earl, Dec 24): the people by name, to get the roles right.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { orgCardVisibility } from "./visible-users";
import { createTestDb, grant } from "./testing/db";

describe("Visible to: an organization's Home cards", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("💳 Fee payments: Owners (Refund), Admins, Directors with Rosters; other cards: every role holder by area", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Olive', 'Owner', '4235550001'), ('5550002', 'Adam', 'Admin', '4235550002'),
         ('5550003', 'Rosa', 'Rosters', '4235550003'), ('5550004', 'Gus', 'Gate', '4235550004')`,
    );
    await grant(db.pool, "5550001 thunder Owner", "5550002 thunder Admin", "5550002 thunder Director", "5550003 thunder Director", "5550004 thunder Director");
    await db.pool.query(
      "insert into director_areas (coach_id, org, area, granted_by) values ('5550003', 'thunder', 'teams', 't'), ('5550004', 'thunder', 'gate', 't')",
    );
    const v = await orgCardVisibility(db.pool, "thunder", (k) => (k === "teams" ? "Rosters" : k === "gate" ? "Gate" : k));
    const names = (k: string) => v[k].map((w) => [w.label, w.names.map((n) => n.name)]);
    expect(names("org-fee-payments")).toEqual([
      ["Owners (see it and Refund)", ["Olive Owner"]],
      ["Admins (see it)", ["Adam Admin"]],
      ["Directors with Rosters (see it; Cash, Check, Waive)", ["Rosa Rosters"]],
      ["CourtCaptain staff (as Owners)", []],
    ]);
    expect(names("org-*")).toEqual([
      ["Owners", ["Olive Owner"]],
      ["Admins", ["Adam Admin"]],
      ["Directors with Gate", ["Gus Gate"]],
      ["Directors with Rosters", ["Rosa Rosters"]],
      ["CourtCaptain staff", []],
    ]);
  });
});
