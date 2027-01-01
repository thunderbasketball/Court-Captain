// Test helpers only (Jan 1, 2027): reads a TeamSnap-style export into registrations, to set up Winter 26/27 players in
// tests. The app no longer reads TeamSnap (Earl: "anything that connects to TeamSnap ... needs to go away").
import type { Pool } from "pg";
import { withTx, type Queryable } from "../../sql";
import type { ParseResult } from "./parse";
import { applyBirthdateFixes } from "../../birthdate-fix";
import { applyParentFixes } from "../../player-parents";

// Replaces TeamSnap's registrations in one transaction (players added in the app stay); players no longer registered
// come off their teams. Refuses if the file had errors,
// so a bad file never clears the old data.
export async function importRegistrations(
  pool: Pool,
  parsed: ParseResult,
  importedBy: string,
  now: Date,
): Promise<{ imported: number }> {
  return withTx(pool, (q) => replaceRegistrations(q, parsed, importedBy, now));
}

// Same, inside a transaction the caller already opened.
export async function replaceRegistrations(
  q: Queryable,
  parsed: ParseResult,
  importedBy: string,
  now: Date,
): Promise<{ imported: number }> {
  if (parsed.errors.length) throw new Error(`File has ${parsed.errors.length} error(s); nothing was changed.`);
  if (!parsed.players.length) throw new Error("No players in the file; nothing was changed.");
  const rows = parsed.players.map((p) => ({ ...p, imported_at: now.toISOString(), imported_by: importedBy }));
  // Each player keeps their program (a new one gets the program open for registration: the table's trigger).
  const kept = await q.query<{ registrant_id: string; program_id: string | null }>(
    "select registrant_id, program_id::text from registrations where added_by is null",
  );
  const programOf = new Map(kept.rows.map((k) => [k.registrant_id, k.program_id]));
  const withProgram = rows.map((p) => {
    const id = programOf.get(p.registrant_id);
    return id ? { ...p, program_id: id } : p;
  });
  await q.query("delete from registrations where added_by is null"); // players added in the app stay
  const r = await q.query("insert into registrations select * from jsonb_populate_recordset(null::registrations, $1)", [
    JSON.stringify(withProgram),
  ]);
  await applyBirthdateFixes(q, true); // birthdays fixed in the app stay fixed
  await applyParentFixes(q, true); // and parents added or fixed in the app
  // A player no longer in registrations comes off every roster (with their uniform there); past check-ins stay.
  await q.query(
    "delete from team_players p where not exists (select 1 from registrations g where g.registrant_id = p.registrant_id)",
  );
  await q.query(
    "delete from team_uniforms u where not exists (select 1 from registrations g where g.registrant_id = u.registrant_id)",
  );
  // A hand import overrides the sheet until the sheet changes again.
  await q.query("update sync_status set source_hash = null where name = 'registrations'");
  return { imported: r.rowCount ?? 0 };
}

// Tests (Jan 1, 2027: the TeamSnap sync is gone; Winter 26/27's registrations stay as the app's record): load sheet-like
// rows as Winter's registrations, as the old sheet sync did.
export async function loadRows(pool: Pool, rows: string[][], now = new Date()) {
  const { parseRegistrations, schoolYearOf } = await import("./parse");
  return importRegistrations(pool, parseRegistrations(rows, { schoolYear: schoolYearOf(now) }), "test", now);
}
