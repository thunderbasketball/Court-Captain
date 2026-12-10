// RefTown export (SPEC.md section 14): a Game Day's League games as a spreadsheet to upload to RefTown, so the referee
// assignor can staff them. A header row, then one row per game placed on the Grid (a time and a court; published or
// not), by gym, then court, then time, with a blank row between courts:
//   Date (12/5/26) · Time (9:00 AM) · Location · SubLocation · Level (Rec/Comp) · CrewType (the League's minimum
//   officials for the grade, Dec 9; else 1st Grade 1-person, the rest 2-person) · Assignor (the League's) · Payor (the
//   Location again).
// Location and SubLocation are RefTown's names for the court (reftown_places, set on the officials group's Games to officiate → ⬇ RefTown → RefTown settings, Dec 9; before, the League's gear → Officials),
// else the app's gym and court names.
// The League's Schedulers and Directors of Events (lib/org-admin areas) download it from Home's Game Days card; the
// assignor's name is set on the officials group's Games to officiate → ⬇ RefTown → RefTown settings.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { PLACE_SQL } from "./scenic-games";
import { isProgramsDirector } from "./scenic-programs";
import { orgHasArea } from "./org-admin";
import { hasFeature } from "./features";
import { isOrgSlug } from "./orgs";
import { withTx, type Queryable } from "./sql";
import { xlsx } from "./xlsx";
import { REFTOWN_HEADER } from "./reftown-header";
export { REFTOWN_HEADER };

type Q = Pick<Queryable, "query">;
type Deps = { pool: Pool; now: () => Date };

export const REFTOWN_WIDTHS = [10, 10, 28, 12, 7, 10, 18, 28];
const ASSIGNOR_MAX = 80;

// Never a formula in a spreadsheet: = + - @ at the start get a leading '.
const cell = (v: string | null | undefined) => {
  const s = (v ?? "").replace(/[\r\n\t]+/g, " ").trim();
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
};
const date = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number);
  return `${m}/${dd}/${String(y).slice(-2)}`;
};
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export const officials = (grade: number, crew?: number | null) => `${crew ?? (grade <= 1 ? 1 : 2)}-person`;
const level = (l: string) => (l === "REC" ? "Rec" : "Comp");

export type RefGame = {
  day: string;
  starts: string;
  gym: string;
  court: string;
  level: string;
  grade: number;
  crew?: number | null; // the League's minimum officials for its grade (program_crew_minimums); none: the standard
  assignor: string | null;
  // For the preview's checks (not in the file):
  id?: string;
  teams?: string; // "Ants at Bees"
  published?: boolean;
  named?: boolean; // RefTown's name is set for its court
  excluded?: boolean; // its court is left out of RefTown (reftown_places.excluded)
};

const byPlace = (a: RefGame, b: RefGame) =>
  a.gym.toLowerCase().localeCompare(b.gym.toLowerCase()) ||
  a.court.toLowerCase().localeCompare(b.court.toLowerCase()) ||
  a.day.localeCompare(b.day) ||
  a.starts.localeCompare(b.starts);
const line = (g: RefGame) => [date(g.day), clock(g.starts), cell(g.gym), cell(g.court), level(g.level), officials(g.grade, g.crew), cell(g.assignor), cell(g.gym)];
const BLANK = ["", "", "", "", "", "", "", ""];

// Pure: the sheet's rows from the games (any order): the header, then by gym, court, then time, a blank row between courts.
export function reftownRows(games: readonly RefGame[]): string[][] {
  const out: string[][] = [[...REFTOWN_HEADER]];
  let last = "";
  for (const g of [...games].sort(byPlace)) {
    const key = `${g.gym}|${g.court}`;
    if (out.length > 1 && key !== last) out.push([...BLANK]);
    last = key;
    out.push(line(g));
  }
  return out;
}

// Pure: the preview (the same rows, each game with its teams and anything to check before sending it to RefTown) and
// the questions for the whole file. `unplaced`: the day's games not on the Grid yet (left out of the file).
export type PreviewRow = { id: string; cells: string[]; teams: string; flags: string[] } | null; // null: the blank row between courts
export type RefPreview = { rows: PreviewRow[]; games: number; questions: string[] };
export function reftownPreview(all: readonly RefGame[], unplaced: number): RefPreview {
  const games = all.filter((g) => !g.excluded);
  const sorted = [...games].sort(byPlace);
  const at = new Map<string, number>();
  for (const g of sorted) at.set(`${g.gym}|${g.court}|${g.day}|${g.starts}`, (at.get(`${g.gym}|${g.court}|${g.day}|${g.starts}`) ?? 0) + 1);
  const rows: PreviewRow[] = [];
  let last = "";
  for (const g of sorted) {
    const key = `${g.gym}|${g.court}`;
    if (rows.length && key !== last) rows.push(null);
    last = key;
    const flags: string[] = [];
    if (g.published === false) flags.push("Not published yet");
    if (g.teams && /\bTBD\b/.test(g.teams)) flags.push("Opponent TBD");
    if ((at.get(`${g.gym}|${g.court}|${g.day}|${g.starts}`) ?? 0) > 1) flags.push("Two games on this court at this time");
    rows.push({ id: g.id ?? "", cells: line(g), teams: g.teams ?? "", flags });
  }
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  const questions: string[] = [];
  if (games.some((g) => !g.assignor)) questions.push("No referee assignor set: the Assignor column is empty. Set it in Games to officiate → ⬇ RefTown → RefTown settings.");
  const unnamed = [...new Set(games.filter((g) => g.named === false).map((g) => `${g.gym}, ${g.court}`))];
  if (unnamed.length)
    questions.push(`No RefTown name for ${unnamed.join("; ")}: the app's name is used. Check it matches RefTown (Gyms, below).`);
  const notPub = games.filter((g) => g.published === false).length;
  if (notPub) questions.push(`${n(notPub, "game")} not published yet: ${notPub === 1 ? "it" : "they"} may still change.`);
  const tbd = games.filter((g) => g.teams && /\bTBD\b/.test(g.teams)).length;
  if (tbd) questions.push(`${n(tbd, "game")} with the opponent TBD: still needs referees?`);
  const clash = sorted.filter((g) => (at.get(`${g.gym}|${g.court}|${g.day}|${g.starts}`) ?? 0) > 1).length;
  if (clash) questions.push(`${n(clash, "game")} share a court and time with another: fix it on the Grid.`);
  const out = new Map<string, number>();
  for (const g of all.filter((x) => x.excluded)) out.set(`${g.gym}, ${g.court}`, (out.get(`${g.gym}, ${g.court}`) ?? 0) + 1);
  if (out.size)
    questions.push(`Left out of RefTown (Gyms, below): ${[...out].map(([k, c]) => `${k} (${n(c, "game")})`).join("; ")}.`);
  if (unplaced) questions.push(`${n(unplaced, "game")} not on the Grid yet (no time or court): left out of the file.`);
  return { rows, games: games.length, questions };
}

// The League's (`org`'s current Leagues') games on this day placed on the Grid. Callers check the viewer.
export async function reftownGames(q: Q, org: string, day: string): Promise<RefGame[]> {
  const r = await q.query<RefGame>(
    `select m.id::text, m.day::text as day, to_char(m.starts, 'HH24:MI') as starts, coalesce(rp.location, place.gym) as gym,
            coalesce(rp.sub_location, place.court, 'Main') as court, rp.location is not null as named,
            coalesce(rp.excluded, false) as excluded,
            g.level, g.grade, (select c.officials from program_crew_minimums c where c.program_id = m.program_id and c.grade = g.grade) as crew,
            p.ref_assignor as assignor, scenic_game_published(m.program_id, m.day, m.team_a) as published,
            case when coalesce(m.home_side, 'a') = 'a' then coalesce(tb.name, 'TBD') || ' at ' || ta.name
                 else ta.name || ' at ' || coalesce(tb.name, 'TBD') end as teams
       from scenic_matchups m join scenic_programs p on p.id = m.program_id and p.kind = 'League' and p.org = $1
       join scenic_teams ta on ta.id = m.team_a left join scenic_teams tb on tb.id = m.team_b
       join scenic_registrations r on r.program_id = m.program_id and r.team_id = m.team_a
       join scenic_pools po on po.id = r.pool_id join scenic_grade_groups g on g.id = po.group_id
       ${PLACE_SQL}
       left join reftown_places rp on rp.org = $1 and rp.court_key = m.court_key
      where m.day = $2::date and m.starts is not null and place.gym is not null
        and ta.name not like '%(DEV)' and coalesce(tb.name, '') not like '%(DEV)'`,
    [org, day],
  );
  return r.rows;
}

// The day's League games not on the Grid yet (no time or no court), for the preview.
export async function reftownUnplaced(q: Q, org: string, day: string): Promise<number> {
  const r = await q.query<{ n: number }>(
    `select count(*)::int as n from scenic_matchups m join scenic_programs p on p.id = m.program_id and p.kind = 'League' and p.org = $1
       join scenic_teams ta on ta.id = m.team_a left join scenic_teams tb on tb.id = m.team_b
      where m.day = $2::date and (m.starts is null or m.court_key is null)
        and ta.name not like '%(DEV)' and coalesce(tb.name, '') not like '%(DEV)'`,
    [org, day],
  );
  return r.rows[0]?.n ?? 0;
}

// The file: "RefTown 2026-12-05.xlsx".
// `skip`: games taken out in the preview (their ids), left out of the file.
export async function reftownFile(q: Q, org: string, day: string, skip: ReadonlySet<string> = new Set()): Promise<{ name: string; bytes: Uint8Array; games: number }> {
  const games = (await reftownGames(q, org, day)).filter((g) => !g.excluded && (!g.id || !skip.has(g.id)));
  return { name: `RefTown ${day}.xlsx`, bytes: xlsx(`Games ${day}`, reftownRows(games), REFTOWN_WIDTHS), games: games.length };
}

// ---- Who may use RefTown (Earl, Dec 9: it belongs on the officials group's page, e.g. Scenic City Officials) ----

// Someone over the officials of a group approved to officiate this League (officiating_partnerships), in these areas.
async function officiatesFor(q: Q, viewer: SessionUser, league: string, areas: ("officials" | "assign")[]): Promise<boolean> {
  const r = await q.query<{ org: string }>(
    "select officials_org as org from officiating_partnerships where for_org = $1 and status = 'approved' order by officials_org",
    [league],
  );
  for (const x of r.rows)
    if (isOrgSlug(x.org) && (await hasFeature(q as Queryable, x.org, "officials")) && (await orgHasArea(q, viewer.coachId, x.org, ...areas)))
      return true;
  return false;
}

// The export (⬇ RefTown, its preview and its Gyms): the League's Schedulers, Directors of Events and Admins, or the
// Directors of Officials and Schedulers of an officials group approved for it.
export async function mayExportReftown(q: Q, viewer: SessionUser, league: unknown): Promise<boolean> {
  if (!isOrgSlug(league)) return false;
  return (await orgHasArea(q, viewer.coachId, league, "programs", "scheduling")) || officiatesFor(q, viewer, league, ["officials", "assign"]);
}

// A League's RefTown settings (assignor, RefTown gyms): Scenic City's Directors of Events, or the Directors of Officials of
// an officials group approved for that League.
export async function mayReftownSettings(q: Q, viewer: SessionUser, programId: string): Promise<boolean> {
  if (await isProgramsDirector(q as Queryable, viewer)) return true;
  const org = (await q.query<{ org: string }>("select org from scenic_programs where id = $1 and kind = 'League'", [programId])).rows[0]?.org;
  return !!org && officiatesFor(q, viewer, org, ["officials"]);
}

// The League's referee assignor (its gear → Officials): Directors of Events. Blank clears it.
export async function setRefAssignor(deps: Deps, viewer: SessionUser, id: unknown, name: unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id)) return { ok: false, message: "That program no longer exists." };
  if (typeof name !== "string") return { ok: false, message: "Type the assignor's name." };
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (clean.length > ASSIGNOR_MAX) return { ok: false, message: `Keep the name under ${ASSIGNOR_MAX} letters.` };
  if (/^[=+\-@]/.test(clean)) return { ok: false, message: "Start the name with a letter." };
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!(await mayReftownSettings(deps.pool, viewer, id))) return { ok: false, message: "Only the League's Directors of Events or its officials group's Directors of Officials can do that." };
  const r = await deps.pool.query(
    "update scenic_programs set ref_assignor = $2, ref_assignor_by = $3, ref_assignor_at = $4 where id = $1 and kind = 'League'",
    [id, clean || null, `${viewer.firstName} ${viewer.lastName}`, deps.now()],
  );
  return r.rowCount ? { ok: true } : { ok: false, message: "That League no longer exists." };
}

// ---- RefTown names and gyms left out (the export's preview → Gyms; the League's gear → Officials) ----

// A court the League plays on: the app's gym and court, RefTown's names when set, whether it's left out of RefTown, and
// (in the preview) how many games it has that day.
export type RefPlace = { key: string; gym: string; court: string; location: string | null; subLocation: string | null; excluded: boolean; games: number };
type Fail = { ok: false; message: string };
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

const placesSql = (where: string) => `
  select m.court_key as key, min(place.gym) as gym, min(coalesce(place.court, 'Main')) as court,
         min(rp.location) as location, min(rp.sub_location) as "subLocation", coalesce(bool_or(rp.excluded), false) as excluded,
         count(*)::int as games
    from scenic_matchups m join scenic_programs p on p.id = m.program_id and p.kind = 'League'
    ${PLACE_SQL}
    left join reftown_places rp on rp.org = p.org and rp.court_key = m.court_key
   where ${where} and m.court_key is not null and m.starts is not null and place.gym is not null
   group by m.court_key`;
const sortPlaces = (l: RefPlace[]) => l.sort((a, b) => a.gym.localeCompare(b.gym) || a.court.localeCompare(b.court));

// Every court this League's games are placed on (any Game Day): its Directors of Events (the gear).
export async function reftownPlaces(q: Q, viewer: SessionUser, programId: unknown): Promise<{ ok: true; places: RefPlace[] } | Fail> {
  if (!isId(programId)) return { ok: false, message: "That program no longer exists." };
  if (!(await mayReftownSettings(q, viewer, programId))) return { ok: false, message: "Only the League's Directors of Events or its officials group's Directors of Officials can do that." };
  return { ok: true, places: sortPlaces((await q.query<RefPlace>(placesSql("m.program_id = $1"), [programId])).rows) };
}

// The courts with the organization's League games that day: the people who export (Schedulers, Directors of Events, Admins).
export async function reftownDayPlaces(q: Q, viewer: SessionUser, org: unknown, day: unknown): Promise<{ ok: true; places: RefPlace[] } | Fail> {
  if (!isOrgSlug(org) || typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, message: "That Game Day isn't there." };
  if (!(await mayExportReftown(q, viewer, org))) return { ok: false, message: "This export isn't available to you." };
  return { ok: true, places: sortPlaces((await q.query<RefPlace>(placesSql("p.org = $1 and m.day = $2::date"), [org, day])).rows) };
}

type PlaceInput = { key?: unknown; location?: unknown; subLocation?: unknown; excluded?: unknown };

// Saves each court's RefTown names (both or neither; neither: the app's names) and whether it's in RefTown. Only the
// courts just read for this viewer may be saved.
async function writePlaces(deps: Deps, viewer: SessionUser, org: string, have: RefPlace[], list: unknown): Promise<{ ok: true; saved: number; excluded: number } | Fail> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!Array.isArray(list) || list.length > 200) return { ok: false, message: "Those names don't look right." };
  const keys = new Set(have.map((p) => p.key));
  const clean = (v: unknown) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : null);
  const rows: { key: string; location: string; sub: string; excluded: boolean }[] = [];
  for (const x of list as PlaceInput[]) {
    const key = typeof x?.key === "string" ? x.key : "";
    const location = clean(x?.location);
    const sub = clean(x?.subLocation);
    if (!keys.has(key) || location === null || sub === null || typeof x.excluded !== "boolean") return { ok: false, message: "A court changed: reload and try again." };
    if (location.length > 80 || sub.length > 80) return { ok: false, message: "Keep each name under 80 letters." };
    if (/^[=+\-@]/.test(location) || /^[=+\-@]/.test(sub)) return { ok: false, message: "Start each name with a letter or number." };
    if (!location !== !sub) return { ok: false, message: "Fill in both the Location and the SubLocation (or neither)." };
    rows.push({ key, location, sub, excluded: x.excluded });
  }
  const by = `${viewer.firstName} ${viewer.lastName}`;
  await withTx(deps.pool, async (q) => {
    for (const r of rows) {
      if (!r.location && !r.excluded) await q.query("delete from reftown_places where org = $1 and court_key = $2", [org, r.key]);
      else
        await q.query(
          `insert into reftown_places (org, court_key, location, sub_location, excluded, updated_by, updated_at) values ($1, $2, $3, $4, $5, $6, $7)
           on conflict (org, court_key) do update set location = excluded.location, sub_location = excluded.sub_location,
             excluded = excluded.excluded, updated_by = excluded.updated_by, updated_at = excluded.updated_at
           where (reftown_places.location, reftown_places.sub_location, reftown_places.excluded)
                 is distinct from (excluded.location, excluded.sub_location, excluded.excluded)`,
          [org, r.key, r.location || null, r.sub || null, r.excluded, by, deps.now()],
        );
    }
  });
  return { ok: true, saved: rows.filter((r) => r.location).length, excluded: rows.filter((r) => r.excluded).length };
}

// From the League's gear → Officials (Directors of Events): any court the League plays on.
export async function saveReftownPlaces(deps: Deps, viewer: SessionUser, programId: unknown, list: unknown) {
  const have = await reftownPlaces(deps.pool, viewer, programId);
  if (!have.ok) return have;
  const org = (await deps.pool.query<{ org: string }>("select org from scenic_programs where id = $1", [programId])).rows[0]?.org;
  if (!org) return { ok: false as const, message: "That program no longer exists." };
  return writePlaces(deps, viewer, org, have.places, list);
}

// From the export's preview → Gyms (whoever exports): that day's courts.
export async function saveReftownDayPlaces(deps: Deps, viewer: SessionUser, org: unknown, day: unknown, list: unknown) {
  const have = await reftownDayPlaces(deps.pool, viewer, org, day);
  if (!have.ok) return have;
  return writePlaces(deps, viewer, org as string, have.places, list);
}
