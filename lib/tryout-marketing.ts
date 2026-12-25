// Tryout marketing (Earl, Dec 24): for a marketing bot (Grok) or any post, flyer or text.
// - Tracked links /t/<season>/<source>: each open is counted per day, and a new sign-up after it is tagged with the source.
// - A public feed (/tryouts/<season>/feed.json) of a Season's open tryouts: dates, times, gyms, grades, the sign-up
//   links and ready-to-post text. Only what the public tryout page already shows: never a player or a family.
// - The counts for its Directors of Programs: opens and sign-ups per source.
import type { Pool } from "pg";
import { isOrgStaff, orgHasArea } from "./org-admin";
import { isOrgSlug } from "./orgs";
import type { Queryable } from "./sql";
import { easternDate } from "./time";
import { cleanSource, tryoutPage, tryoutWhen } from "./tryout-signup";
export { cleanSource, SOURCE_RE } from "./tryout-signup";

// The links shown ready to share; any other short word works too (/t/12/church-flyer).
export const SOURCES = ["grok", "x", "facebook", "instagram", "text", "flyer"] as const;
export const sourceCookie = (programId: string) => `cc_tryout_from_${programId}`;

// A tracked link opened: counts it (only for a Season with Tryouts). Returns whether it's a real Season.
export async function countClick(q: Pick<Queryable, "query">, programId: unknown, source: unknown, now: Date): Promise<boolean> {
  const s = cleanSource(source);
  if (typeof programId !== "string" || !/^\d{1,18}$/.test(programId)) return false;
  const p = await q.query("select 1 from player_programs where id = $1 and kind = 'Season' and tryouts", [programId]);
  if (!p.rowCount) return false;
  if (s)
    await q.query(
      `insert into tryout_link_clicks (program_id, source, day, n) values ($1, $2, $3::date, 1)
       on conflict (program_id, source, day) do update set n = tryout_link_clicks.n + 1`,
      [programId, s, easternDate(now)],
    );
  return true;
}

const gradeWord = (g: string) => (g === "K" ? "K" : `${g}${g === "1" ? "st" : g === "2" ? "nd" : g === "3" ? "rd" : "th"}`);
export const gradesText = (grades: string[]) => {
  const sorted = [...grades].sort((a, b) => (a === "K" ? 0 : Number(a)) - (b === "K" ? 0 : Number(b)));
  if (!sorted.length) return "all grades";
  return sorted.length === 1 ? `${gradeWord(sorted[0])} grade` : `${gradeWord(sorted[0])}–${gradeWord(sorted[sorted.length - 1])} grade`;
};
const whoText = (genders: string[], grades: string[]) =>
  `${genders.length === 1 ? genders[0] : "Boys and Girls"} ${gradesText(grades)}`;

export type TryoutFeed = {
  organization: string;
  season: string;
  price: string;
  signup_url: string; // tagged with the source asked for (?from=…), else untagged
  updated: string; // ISO
  tryouts: { when: string; date: string; starts_at: string; who: string; genders: string[]; grades: string[]; location: string | null }[];
  posts: string[]; // ready-to-post text, one per tryout, then one for the whole Season
  note: string;
};

// The public feed for a Season with Tryouts (null: none). `site` is the app's address; `source` tags its links.
export async function tryoutFeed(q: Pick<Queryable, "query">, programId: unknown, now: Date, site: string, source: unknown): Promise<TryoutFeed | null> {
  const p = await tryoutPage(q, programId, now);
  if (!p) return null;
  const s = cleanSource(source);
  const url = s ? `${site}/t/${p.programId}/${s}` : `${site}/tryouts/${p.programId}`;
  const tryouts = p.tryouts.map((t) => ({
    when: tryoutWhen(t.startsAt),
    date: easternDate(new Date(t.startsAt)),
    starts_at: t.startsAt,
    who: whoText(t.genders, t.grades),
    genders: t.genders,
    grades: t.grades,
    location: t.location,
  }));
  const posts = [
    ...tryouts.map(
      (t) =>
        `🏀 ${p.orgName} ${p.programName} tryouts: ${t.who}, ${t.when}${t.location ? ` at ${t.location}` : ""}. Free. Register: ${url}`,
    ),
    ...(tryouts.length
      ? [`🏀 ${p.orgName} ${p.programName} tryouts are coming up. Free for every player. Pick your player's grade to see their date: ${url}`]
      : []),
  ];
  return {
    organization: p.orgName,
    season: p.programName,
    price: "Free",
    signup_url: url,
    updated: now.toISOString(),
    tryouts,
    posts,
    note: tryouts.length
      ? "Times are Eastern. Post only these dates, times and places; they change here when the organization changes them."
      : "Tryout registration isn't open right now. Don't post dates until tryouts are listed here.",
  };
}

// An organization's tryouts now (Earl, Dec 24: one link for every future tryout, e.g. tryout.thunderbball.org): its
// Season with Tryouts whose next tryout open for sign-up is soonest; else its next Season with Tryouts still to start;
// null when there's none. `key` is a Season id (returned as is when it's one) or an organization's slug.
export async function currentTryoutSeason(q: Pick<Queryable, "query">, key: unknown, now: Date): Promise<string | null> {
  if (typeof key !== "string") return null;
  if (/^\d{1,18}$/.test(key)) return key;
  if (!/^[a-z0-9-]{1,40}$/.test(key)) return null;
  const today = easternDate(now);
  const open = await q.query<{ id: string }>(
    `select p.id::text from player_programs p join events e on e.program_id = p.id and e.kind = 'Tryouts'
      where p.org = $1 and p.kind = 'Season' and p.tryouts and e.starts_at > $2
        and (e.signup_opens is null or e.signup_opens <= $3::date) and (e.signup_closes is null or e.signup_closes >= $3::date)
      order by e.starts_at, p.id limit 1`,
    [key, now, today],
  );
  if (open.rows[0]) return open.rows[0].id;
  const next = await q.query<{ id: string }>(
    `select id::text from player_programs where org = $1 and kind = 'Season' and tryouts and (starts_on is null or starts_on >= $2::date)
      order by starts_on nulls last, id limit 1`,
    [key, today],
  );
  return next.rows[0]?.id ?? null;
}

export type SourceCount = { source: string; opens: number; signups: number };
// Opens and sign-ups per source (Directors of Programs; the page checks who sees it), most sign-ups first.
export async function sourceCounts(q: Pick<Queryable, "query">, programId: string): Promise<SourceCount[]> {
  const r = await q.query<SourceCount>(
    `select source, coalesce(sum(opens), 0)::int as opens, coalesce(sum(signups), 0)::int as signups from (
       select source, n as opens, 0 as signups from tryout_link_clicks where program_id = $1
       union all
       select coalesce(source, 'direct'), 0, 1 from tryout_signups where program_id = $1
     ) x group by source order by signups desc, opens desc, source`,
    [programId],
  );
  return r.rows;
}

// Where each link was posted (Earl, Dec 25; tryout_link_notes, 293): notes on 📈 Marketing links and posts, newest first
// per word, with who and when. For the Season's Directors of Programs (and Owners and Admins).
export type LinkNote = { id: string; source: string; note: string; by: string; at: string };
export async function linkNotes(q: Pick<Queryable, "query">, programId: string): Promise<LinkNote[]> {
  const r = await q.query<{ id: string; source: string; note: string; by: string; at: Date }>(
    `select n.id::text, n.source, n.note, coalesce(nullif(trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')), ''), n.added_by) as by, n.added_at as at
       from tryout_link_notes n left join users u on u.coach_id = n.added_by
      where n.program_id = $1 order by n.source, n.added_at desc, n.id desc`,
    [programId],
  );
  return r.rows.map((x) => ({ ...x, at: new Date(x.at).toISOString() }));
}

type NoteDeps = { pool: Pool; now: () => Date };
type Viewer = { coachId: string; actingBy?: unknown };
type NoteResult = { ok: true } | { ok: false; message: string };
async function mayNote(pool: Pool, viewer: Viewer, programId: unknown): Promise<string | null> {
  if (viewer.actingBy) return "You're viewing the app as someone else, so nothing can be changed.";
  if (typeof programId !== "string" || !/^\d{1,18}$/.test(programId)) return "That season is gone.";
  const org = (await pool.query<{ org: string }>("select org from player_programs where id = $1 and tryouts", [programId])).rows[0]?.org;
  if (!org) return "That season is gone.";
  if (!(await orgHasArea(pool, viewer.coachId, org as Parameters<typeof orgHasArea>[2], "players", "practices")))
    return "Only a Director of Programs can add notes here.";
  return null;
}

export async function addLinkNote(deps: NoteDeps, viewer: Viewer, input: { programId: unknown; source: unknown; note: unknown }): Promise<NoteResult> {
  const no = await mayNote(deps.pool, viewer, input.programId);
  if (no) return { ok: false, message: no };
  const source = typeof input.source === "string" ? cleanSource(input.source.trim().replace(/^\/+/, "")) : null;
  if (!source || source === "direct") return { ok: false, message: "Use a short word for the link: letters, numbers or dashes (like facebook or church-flyer)." };
  const note = typeof input.note === "string" ? input.note.trim().replace(/\s+/g, " ") : "";
  if (!note) return { ok: false, message: "Say where you posted it." };
  if (note.length > 200) return { ok: false, message: "Keep the note under 200 characters." };
  if (/^[=+\-@]/.test(note)) return { ok: false, message: "A note can't start with = + - or @." };
  await deps.pool.query("insert into tryout_link_notes (program_id, source, note, added_by, added_at) values ($1, $2, $3, $4, $5)", [
    input.programId,
    source,
    note,
    viewer.coachId,
    deps.now(),
  ]);
  return { ok: true };
}

export async function deleteLinkNote(deps: NoteDeps, viewer: Viewer, input: { programId: unknown; id: unknown }): Promise<NoteResult> {
  const no = await mayNote(deps.pool, viewer, input.programId);
  if (no) return { ok: false, message: no };
  if (typeof input.id !== "string" || !/^\d{1,18}$/.test(input.id)) return { ok: false, message: "That note is gone." };
  await deps.pool.query("delete from tryout_link_notes where id = $1 and program_id = $2", [input.id, input.programId]);
  return { ok: true };
}

// Where tryout sign-ups come from (Earl, Dec 26), for the tryout page's chart: each tracked link word (or "direct") with
// its active sign-ups, withdrawn ones and link opens, most sign-ups first. Only the organization's staff (Owners, Admins,
// Directors); null for anyone else.
export type SignupSource = { source: string; signups: number; withdrawn: number; opens: number };
export async function signupSources(q: Pick<Queryable, "query">, viewer: { coachId: string } | null, programId: string): Promise<SignupSource[] | null> {
  if (!viewer || !/^\d{1,18}$/.test(programId)) return null;
  const org = (await q.query<{ org: string }>("select org from player_programs where id = $1 and tryouts", [programId])).rows[0]?.org;
  if (!org || !isOrgSlug(org) || !(await isOrgStaff(q, viewer.coachId, org))) return null;
  const r = await q.query<SignupSource>(
    `select source, sum(signups)::int as signups, sum(withdrawn)::int as withdrawn, sum(opens)::int as opens from (
       select source, 0 as signups, 0 as withdrawn, n as opens from tryout_link_clicks where program_id = $1
       union all
       select coalesce(source, 'direct'), (withdrawn_at is null)::int, (withdrawn_at is not null)::int, 0 from tryout_signups where program_id = $1
     ) x group by source order by 2 desc, 4 desc, source`,
    [programId],
  );
  return r.rows;
}
