// Officials' game notes (SPEC.md section 13; Earl, Dec 6): a League game's officials (on it in game_officials) can leave
// notes on it (up to 500 characters each, as many as needed) for the League and the hosting organization's staff: the
// Game Day Report and Scores show them; the officials see them on their past games. The writer can take theirs off.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { withTx, type Queryable } from "./sql";

type Q = Pick<Queryable, "query">;
type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
export const OFFICIAL_NOTE_MAX = 500;

export type OfficialNote = { id: string; matchupId: string; note: string; by: string; byId: string | null; at: string };

export async function addOfficialNote(deps: Deps, viewer: SessionUser, matchupId: unknown, text: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(matchupId)) return { ok: false, message: "That game wasn't found." };
  const note = typeof text === "string" ? text.replace(/[ \t]+/g, " ").trim() : "";
  if (!note) return { ok: false, message: "Type the note." };
  if (note.length > OFFICIAL_NOTE_MAX) return { ok: false, message: `A note can be up to ${OFFICIAL_NOTE_MAX} characters.` };
  return withTx(deps.pool, async (q) => {
    const on = (await q.query<{ officials_org: string }>("select officials_org from game_officials where matchup_id = $1 and coach_id = $2", [matchupId, viewer.coachId])).rows[0];
    if (!on) return { ok: false as const, message: "Only the game's officials can leave a note on it." };
    await q.query("insert into game_official_notes (matchup_id, officials_org, note, noted_by, noted_by_id, noted_at) values ($1, $2, $3, $4, $5, $6)", [
      matchupId,
      on.officials_org,
      note,
      `${viewer.firstName} ${viewer.lastName}`,
      viewer.coachId,
      deps.now(),
    ]);
    return { ok: true as const };
  });
}

// Take one off: its writer only.
export async function removeOfficialNote(deps: Deps, viewer: SessionUser, id: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(id)) return { ok: false, message: "That wasn't found." };
  const r = await deps.pool.query("delete from game_official_notes where id = $1 and noted_by_id = $2", [id, viewer.coachId]);
  return r.rowCount ? { ok: true } : { ok: false, message: "Only the official who wrote it can take it off." };
}

// These games' notes, oldest first. Callers check who may see them (the League's and the host's staff, the officials).
export async function officialNotes(q: Q, matchupIds: string[]): Promise<OfficialNote[]> {
  if (!matchupIds.length) return [];
  const r = await q.query<{ id: string; matchup_id: string; note: string; noted_by: string; noted_by_id: string | null; noted_at: Date }>(
    `select n.id::text, n.matchup_id::text, n.note, n.noted_by, n.noted_by_id, n.noted_at
       from game_official_notes n where n.matchup_id = any($1::bigint[]) order by n.matchup_id, n.noted_at, n.id`,
    [matchupIds],
  );
  return r.rows.map((x) => ({ id: x.id, matchupId: x.matchup_id, note: x.note, by: x.noted_by, byId: x.noted_by_id, at: x.noted_at.toISOString() }));
}
