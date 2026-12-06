// Gym notes (SPEC.md section 13): an organization's Facilities managers (who may set its gyms: lib/places.ts
// managesGyms; Owners and Admins, and its Directors of Facilities) post a short note on one of its gyms, 1 or 2 bullet
// points of up to 100 characters, shown on every game at that gym (team cards, Game Days, Scores, the week's games,
// public schedules) until it expires: "Just today" (11:59 PM Eastern that day) or a date and time they pick (within a
// year). One note per gym (a new one replaces it); who posted it recorded (gym_notes, 245). PLACE_SQL (lib/scenic-games)
// carries a game's live note as place.gym_note.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { isOrgSlug } from "./orgs";
import { managesGyms } from "./places";
import { withTx, type Queryable } from "./sql";
import { easternDate, zonedTime } from "./time";

type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true } | { ok: false; message: string };
export const NOTE_MAX = 100; // characters per bullet
const YEAR = 366 * 86_400_000;

export type GymNoteRow = { gymId: string; gym: string; bullets: string[] | null; expiresAt: string | null; setBy: string | null; setAt: string | null };

// One bullet: trimmed, its own "•", "-" or "*" taken off, one line; "" when empty; null when too long.
export function cleanBullet(v: unknown): string | null {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim().replace(/^[•*\-–]\s*/, "") : "";
  return s.length > NOTE_MAX ? null : s;
}

// When the note ends: "today" (11:59 PM Eastern today), or "until" a date (YYYY-MM-DD) and time (HH:MM), Eastern.
export function noteEnds(input: { ends?: unknown; date?: unknown; time?: unknown }, now: Date): Date | string {
  if (input.ends === "today") {
    const [y, m, d] = easternDate(now).split("-").map(Number);
    return zonedTime(y, m, d, 23, 59);
  }
  if (input.ends !== "until") return "Pick Just today or a date and time.";
  const date = typeof input.date === "string" ? input.date : "";
  const time = typeof input.time === "string" ? input.time : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return "Pick the date and time it ends.";
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return "Pick the date and time it ends.";
  const at = zonedTime(y, m, d, h, mi);
  if (at.getTime() <= now.getTime()) return "Pick a date and time that hasn't passed.";
  if (at.getTime() - now.getTime() > YEAR) return "A note can last up to a year.";
  return at;
}

// The organization's gyms, by name, each with its note while it lasts. Null: they don't manage its gyms.
export async function gymNotes(q: Pick<Queryable, "query">, viewer: SessionUser, org: string, now: Date): Promise<GymNoteRow[] | null> {
  if (!isOrgSlug(org) || !(await managesGyms(q, viewer, org))) return null;
  const r = await q.query<GymNoteRow>(
    `select g.id::text as "gymId", g.name as gym, n.bullets, n.expires_at::text as "expiresAt", n.set_by as "setBy", n.set_at::text as "setAt"
       from gyms g left join gym_notes n on n.gym_id = g.id and n.expires_at > $2
      where g.org = $1 order by lower(g.name)`,
    [org, now],
  );
  return r.rows;
}

// Post (or replace) a gym's note, or take it down (no bullets). Checked here: they manage the gym's organization.
export async function saveGymNote(
  deps: Deps,
  viewer: SessionUser,
  gymId: unknown,
  input: { bullets?: unknown; ends?: unknown; date?: unknown; time?: unknown },
): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (typeof gymId !== "string" || !/^\d{1,18}$/.test(gymId)) return { ok: false, message: "That gym wasn't found." };
  const raw = Array.isArray(input.bullets) ? input.bullets.slice(0, 3) : [];
  if (raw.length > 2) return { ok: false, message: "A note has up to 2 bullet points." };
  const bullets: string[] = [];
  for (const b of raw) {
    const s = cleanBullet(b);
    if (s === null) return { ok: false, message: `Each bullet point can be up to ${NOTE_MAX} characters.` };
    if (s) bullets.push(s);
  }
  return withTx(deps.pool, async (q) => {
    const gym = (await q.query<{ org: string }>("select org from gyms where id = $1 for update", [gymId])).rows[0];
    if (!gym || !(await managesGyms(q, viewer, gym.org))) return { ok: false as const, message: "Only the gym's Facilities managers can post its notes." };
    if (!bullets.length) {
      await q.query("delete from gym_notes where gym_id = $1", [gymId]);
      return { ok: true as const };
    }
    const ends = noteEnds(input, deps.now());
    if (typeof ends === "string") return { ok: false as const, message: ends };
    await q.query(
      `insert into gym_notes (gym_id, bullets, expires_at, set_by, set_at) values ($1, $2, $3, $4, $5)
       on conflict (gym_id) do update set bullets = excluded.bullets, expires_at = excluded.expires_at, set_by = excluded.set_by, set_at = excluded.set_at`,
      [gymId, bullets, ends, `${viewer.firstName} ${viewer.lastName}`, deps.now()],
    );
    return { ok: true as const };
  });
}
