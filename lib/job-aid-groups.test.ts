import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { jobAidNeeds } from "./job-aid-groups";
import { createTestDb, grant } from "./testing/db";

const person = (coachId: string): SessionUser =>
  ({ coachId, firstName: "P", lastName: "X", isDirector: false, isCoach: false, requestPending: false, hasThunderRole: false }) as SessionUser;

describe("which Job Aids show", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());

  it("an Admin sees every role's, but on an officials group's page only the Officials aids; an official sees theirs", async () => {
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell) values ('5550801', 'Ada', 'X', '4235550801'), ('5550802', 'Ref', 'X', '4235550802');
       insert into organizations (slug, name, short_name, kind) values ('refs', 'Refs', 'Refs', 'Organization');
       insert into org_role_types (org, role) values ('refs', 'Owner'), ('refs', 'Admin') on conflict do nothing;
       insert into org_features (org, feature, source, turned_on_by) values ('refs', 'officials', 'setup', 't') on conflict do nothing;
       insert into org_officials (org, coach_id, added_by, level) values ('refs', '5550802', 't', 'Certified');`,
    );
    await grant(db.pool, "5550801 refs Admin");
    const ada = person("5550801");
    expect(await jobAidNeeds(db.pool, ada)).toEqual(["coach", "host", "gate", "scores", "league", "officials", "referee"]);
    expect(await jobAidNeeds(db.pool, ada, "refs")).toEqual(["officials", "referee"]);
    const ref = person("5550802");
    expect(await jobAidNeeds(db.pool, ref)).toEqual(["referee"]);
    expect(await jobAidNeeds(db.pool, ref, "refs")).toEqual(["referee"]);
    expect(await jobAidNeeds(db.pool, ref, "scenic-city")).toEqual(["referee"]); // nothing of theirs there: all of theirs
  }, 120_000);
});
