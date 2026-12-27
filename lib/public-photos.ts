// An organization's public page photos (Public page step 3; Earl, Dec 27; migration 306): up to 6, shown as a row to
// swipe on its 👋 About card. The browser shrinks each before upload; the server checks it's a real JPEG, WebP or PNG
// of 400 KB at most. Owners and Admins add, remove and reorder them.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { logoType } from "./org-signup";
import { withTx, type Queryable } from "./sql";

type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };

export const MAX_PHOTOS = 6;
export const MAX_PHOTO_BYTES = 400 * 1024;

export type PublicPhoto = { id: string; src: string };

export async function listPhotos(q: Pick<Queryable, "query">, org: string): Promise<PublicPhoto[]> {
  const r = await q.query<{ id: string }>("select id::text from org_public_photos where org = $1 order by position, id", [org]);
  return r.rows.map((p) => ({ id: p.id, src: `/org-photo/${p.id}` }));
}

const isAdmin = async (q: Pick<Queryable, "query">, viewer: SessionUser, org: string) =>
  !!(await q.query<{ ok: boolean }>("select acts_as($1, $2, 'Admin') as ok", [viewer.coachId, org])).rows[0]?.ok;
const okOrg = (org: unknown): org is string => typeof org === "string" && /^[a-z0-9-]{1,60}$/.test(org);
const okId = (id: unknown): id is string => typeof id === "string" && /^\d{1,18}$/.test(id);
const NOT_ADMIN = "Only an Owner or Admin of this organization can change its public page photos.";

export async function addPhoto(deps: Deps, viewer: SessionUser, org: unknown, bytes: Uint8Array | null): Promise<Result> {
  if (!okOrg(org)) return { ok: false, message: "Pick an organization." };
  if (!bytes || !bytes.length) return { ok: false, message: "Choose a photo." };
  if (bytes.length > MAX_PHOTO_BYTES) return { ok: false, message: "That photo is too big (400 KB at most). Try a smaller one." };
  const type = logoType(bytes);
  if (!type) return { ok: false, message: "The photo must be a JPEG, WebP or PNG image." };
  if (!(await isAdmin(deps.pool, viewer, org))) return { ok: false, message: NOT_ADMIN };
  return withTx(deps.pool, async (q) => {
    // One change at a time per organization: the count and the next place can't collide.
    await q.query("select pg_advisory_xact_lock(hashtext('org-photos:' || $1))", [org]);
    const n = (await q.query<{ n: number; last: number | null }>("select count(*)::int as n, max(position) as last from org_public_photos where org = $1", [org])).rows[0];
    if (n.n >= MAX_PHOTOS) return { ok: false as const, message: `Up to ${MAX_PHOTOS} photos. Remove one first.` };
    await q.query("insert into org_public_photos (org, position, bytes, type, added_by, added_at) values ($1, $2, $3, $4, $5, $6)", [
      org,
      (n.last ?? 0) + 1,
      Buffer.from(bytes),
      type,
      `${viewer.firstName} ${viewer.lastName}`.trim(),
      deps.now(),
    ]);
    return { ok: true as const };
  });
}

export async function removePhoto(deps: Deps, viewer: SessionUser, org: unknown, id: unknown): Promise<Result> {
  if (!okOrg(org) || !okId(id)) return { ok: false, message: "Pick a photo." };
  if (!(await isAdmin(deps.pool, viewer, org))) return { ok: false, message: NOT_ADMIN };
  const r = await deps.pool.query("delete from org_public_photos where id = $1 and org = $2", [id, org]);
  return r.rowCount ? { ok: true } : { ok: false, message: "That photo is already gone." };
}

// Moves a photo one place earlier (-1) or later (+1).
export async function movePhoto(deps: Deps, viewer: SessionUser, org: unknown, id: unknown, dir: unknown): Promise<Result> {
  if (!okOrg(org) || !okId(id) || (dir !== -1 && dir !== 1)) return { ok: false, message: "Pick a photo." };
  if (!(await isAdmin(deps.pool, viewer, org))) return { ok: false, message: NOT_ADMIN };
  return withTx(deps.pool, async (q) => {
    await q.query("select pg_advisory_xact_lock(hashtext('org-photos:' || $1))", [org]);
    const ids = (await q.query<{ id: string }>("select id::text from org_public_photos where org = $1 order by position, id", [org])).rows.map((r) => r.id);
    const i = ids.indexOf(id);
    if (i < 0) return { ok: false as const, message: "That photo is gone." };
    const j = i + dir;
    if (j < 0 || j >= ids.length) return { ok: true as const };
    [ids[i], ids[j]] = [ids[j], ids[i]];
    for (const [k, pid] of ids.entries()) await q.query("update org_public_photos set position = $2 where id = $1", [pid, k + 1]);
    return { ok: true as const };
  });
}
