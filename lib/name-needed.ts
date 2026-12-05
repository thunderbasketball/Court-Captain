// A name to finish (SPEC.md section 2): someone added with TBD as their first or last name (an official whose last
// name isn't known yet, a coach named later) is asked for it the first time they're in the app, on any page, until
// it's saved. Only a TBD part can be changed here, and only by the person themself (never while viewed as them).
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { cleanName } from "./auth/validate";
import { withTx } from "./sql";

type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };

export const isTbd = (s: string | null | undefined) => !s || /^\s*tbd\s*$/i.test(s);
// Which parts of their name are still TBD (none: nothing to ask).
export function nameToFinish(viewer: Pick<SessionUser, "firstName" | "lastName" | "actingBy">): { first: boolean; last: boolean } | null {
  if (viewer.actingBy) return null;
  const first = isTbd(viewer.firstName);
  const last = isTbd(viewer.lastName);
  return first || last ? { first, last } : null;
}

export async function finishMyName(deps: Deps, viewer: SessionUser, input: { first?: unknown; last?: unknown }): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  return withTx(deps.pool, async (q) => {
    // Read from their record (not the browser): only the TBD parts can be set.
    const u = (await q.query<{ first: string; last: string }>("select first_name as first, last_name as last from users where coach_id = $1 for update", [viewer.coachId])).rows[0];
    if (!u) return { ok: false as const, message: "Please log in again." };
    const needFirst = isTbd(u.first);
    const needLast = isTbd(u.last);
    if (!needFirst && !needLast) return { ok: true as const };
    const first = needFirst ? cleanName(input.first) : u.first;
    const last = needLast ? cleanName(input.last) : u.last;
    if (!first || !last || isTbd(first) || isTbd(last)) return { ok: false as const, message: "Enter your first and last name (letters only)." };
    await q.query("update users set first_name = $2, last_name = $3, updated_at = $4, updated_by = $5 where coach_id = $1", [
      viewer.coachId,
      first,
      last,
      deps.now(),
      `${first} ${last} (self)`,
    ]);
    // The League's copies of staff kept with their name follow.
    await q.query("update scenic_team_staff set first_name = $2, last_name = $3 where coach_id = $1", [viewer.coachId, first, last]);
    return { ok: true as const };
  });
}
