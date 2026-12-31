import { describe, expect, it } from "vitest";
import { orgTypeMap, startsWith } from "./platform-org-types";

const fake = (staff: boolean) => ({
  query: async (sql: string) =>
    sql.includes("platform_admins")
      ? { rowCount: staff ? 1 : 0, rows: staff ? [{}] : [] }
      : {
          rows: [
            { slug: "a", name: "Alpha League", kind: "League", features: ["court-teams", "court-sync"] },
            { slug: "b", name: "Bravo Refs", kind: "Officials", features: ["court-officials", "court-sync"] },
            { slug: "c", name: "Cedar School", kind: "School", features: [null] },
          ],
        },
});

describe("org types and features", () => {
  it("what each type starts with", () => {
    expect(startsWith("Officials")).toEqual(["alerts", "court-officials", "court-sync"]);
    expect(startsWith("School")).toEqual(["court-club", "court-facilities", "alerts"]);
    // A League's starter pack: its events and the Scheduler (Earl, Dec 31).
    expect(startsWith("League")).toEqual(["court-club", "court-facilities", "alerts", "court-teams", "court-sync"]);
  });

  it("staff only; each org under its type with its features; each feature with who has it", async () => {
    expect(await orgTypeMap(fake(false) as never, { coachId: "5550001" } as never)).toBeNull();
    const m = (await orgTypeMap(fake(true) as never, { coachId: "5550001" } as never))!;
    const t = (k: string) => m.types.find((x) => x.kind === k)!;
    expect(t("League").orgs[0].features).toEqual(["court-teams", "court-sync", "court-club", "court-facilities", "alerts"]);
    expect(t("Officials").orgs[0].features).toEqual(["court-officials", "court-sync", "alerts"]); // no teams or gyms
    expect(t("School").orgs[0].features).toEqual(["court-club", "court-facilities", "alerts"]);
    const f = (k: string) => m.features.find((x) => x.key === k)!;
    expect(f("court-sync").byKind).toEqual({ League: ["Alpha League"], Officials: ["Bravo Refs"] });
    expect(f("court-teams")).toMatchObject({ price: "Paid", turnsOn: ["team-registration", "programs", "chat"] });
    expect(f("alerts").price).toBe("Every org");
  });
});
