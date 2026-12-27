import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import { createTestDb, grant } from "./testing/db";
import { addPhoto, listPhotos, MAX_PHOTO_BYTES, movePhoto, removePhoto } from "./public-photos";
import { publicAbout } from "./public-about";

describe("public page photos", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => {
    await db?.drop();
  });
  const now = new Date("2027-01-05T15:00:00Z");
  const deps = () => ({ pool: db.pool, now: () => now });
  const ada = { coachId: "5550001", firstName: "Ada", lastName: "X" } as SessionUser;
  const bo = { coachId: "5550002", firstName: "Bo", lastName: "X" } as SessionUser;
  const jpeg = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(n).fill(7)]);
  beforeEach(async () => {
    await db.reset();
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Ada', 'X', '4235550001'), ('5550002', 'Bo', 'X', '4235550002')");
    await grant(db.pool, "5550001 thunder Admin");
    await grant(db.pool, "5550002 thunder Director");
  });

  it("Owners and Admins add up to 6 real images, reorder and remove them; others can't", async () => {
    expect(await addPhoto(deps(), bo, "thunder", jpeg(10))).toMatchObject({ ok: false, message: expect.stringMatching(/Owner or Admin/) });
    expect(await addPhoto(deps(), ada, "thunder", new Uint8Array([1, 2, 3, 4]))).toMatchObject({ ok: false, message: expect.stringMatching(/JPEG, WebP or PNG/) });
    expect(await addPhoto(deps(), ada, "thunder", jpeg(MAX_PHOTO_BYTES))).toMatchObject({ ok: false, message: expect.stringMatching(/too big/) });
    for (let i = 0; i < 6; i++) expect(await addPhoto(deps(), ada, "thunder", jpeg(10 + i))).toEqual({ ok: true });
    expect(await addPhoto(deps(), ada, "thunder", jpeg(20))).toMatchObject({ ok: false, message: expect.stringMatching(/Up to 6/) });
    const ids = (await listPhotos(db.pool, "thunder")).map((p) => p.id);
    expect(ids).toHaveLength(6);
    expect((await db.pool.query("select distinct added_by from org_public_photos")).rows).toEqual([{ added_by: "Ada X" }]);
    // The last one first: moved earlier five times (and once more does nothing).
    for (let i = 0; i < 6; i++) expect(await movePhoto(deps(), ada, "thunder", ids[5], -1)).toEqual({ ok: true });
    expect((await listPhotos(db.pool, "thunder")).map((p) => p.id)).toEqual([ids[5], ...ids.slice(0, 5)]);
    expect(await movePhoto(deps(), bo, "thunder", ids[0], 1)).toMatchObject({ ok: false });
    expect(await removePhoto(deps(), bo, "thunder", ids[0])).toMatchObject({ ok: false });
    expect(await removePhoto(deps(), ada, "scenic-city", ids[0])).toMatchObject({ ok: false }); // another organization's
    expect(await removePhoto(deps(), ada, "thunder", ids[0])).toEqual({ ok: true });
    expect((await listPhotos(db.pool, "thunder")).map((p) => p.id)).toEqual([ids[5], ...ids.slice(1, 5)]);
    // On the About card, in order.
    expect((await publicAbout(db.pool, "thunder", now))?.photos).toEqual([ids[5], ...ids.slice(1, 5)].map((id) => `/org-photo/${id}`));
  }, 60_000);
});
