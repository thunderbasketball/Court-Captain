// CourtCaptain's own page (SPEC.md section 14), for CourtCaptain staff: how the app is used (each organization's people
// on it, coaches using it, rosters complete), where things are stuck (bottlenecks, each with what to do), the next steps
// that follow from them, and staff's own To do list. Read when its card is opened.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { coachUse } from "./coach-use";
import { orgFeatures } from "./features";
import { unpublishedEvents } from "./org-metrics";
import { isPlatformAdmin } from "./platform";
import { rosterTeams } from "./roster-done";
import type { Queryable } from "./sql";
import { easternDate } from "./time";

type Deps = { pool: Pool; now: () => Date };
type Q = Pick<Queryable, "query">;
const pct = (a: number, b: number) => (b ? Math.round((a * 100) / b) : 0);
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

// ---- Analytics ----

export type OrgUse = {
  slug: string;
  name: string;
  people: number; // its people with an active login (any role there)
  active7: number; // different people who opened its pages in the last 7 days
  active30: number;
  views7: number; // its page views in the last 7 days
  coaches: { using: number; total: number; percent: number } | null; // coaches on the app in the last 7 days
  rosters: { done: number; total: number; percent: number } | null; // teams with a complete roster
};
export type Analytics = {
  users: number; // active logins
  active7: number; // different people on the app in the last 7 days (any organization)
  active30: number;
  new7: number; // logins made in the last 7 days
  views7: number;
  coachesNoEmail: { none: number; total: number }; // coaches (any team) with no email: texts only
  orgs: OrgUse[]; // busiest first
};

export async function analytics(q: Q, now: Date): Promise<Analytics> {
  const [totals, perOrg, noEmail, orgs] = await Promise.all([
    q.query<{ users: number; active7: number; active30: number; new7: number; views7: number }>(
      `select (select count(*)::int from users where active) as users,
              (select count(distinct coach_id)::int from site_visits where hour > $1::timestamptz - interval '7 days') as active7,
              (select count(distinct coach_id)::int from site_visits where hour > $1::timestamptz - interval '30 days') as active30,
              (select count(*)::int from users where active and created_at > $1::timestamptz - interval '7 days') as new7,
              (select coalesce(sum(views), 0)::int from site_visits where hour > $1::timestamptz - interval '7 days') as views7`,
      [now],
    ),
    q.query<{ org: string; active7: number; active30: number; views7: number }>(
      `select org, count(distinct coach_id) filter (where hour > $1::timestamptz - interval '7 days')::int as active7,
              count(distinct coach_id)::int as active30,
              coalesce(sum(views) filter (where hour > $1::timestamptz - interval '7 days'), 0)::int as views7
         from site_visits where hour > $1::timestamptz - interval '30 days' group by org`,
      [now],
    ),
    q.query<{ none: number; total: number }>(
      `with c as (
         select coach_id from team_staff where role in ('HeadCoach', 'AsstCoach')
         union select coach_id from org_team_coaches where role in ('HeadCoach', 'AsstCoach')
         union select t.coach_id from scenic_teams t join scenic_registrations r on r.team_id = t.id and r.removed_by is null
                 join scenic_programs p on p.id = r.program_id and p.ends_on >= $1::date where t.coach_id is not null)
       select count(*) filter (where coalesce(u.verified_email, u.email, '') not like '%@%')::int as none, count(*)::int as total
         from c join users u on u.coach_id = c.coach_id and u.active`,
      [easternDate(now)],
    ),
    q.query<{ slug: string; name: string; people: number }>(
      `select o.slug, o.name, (select count(distinct r.coach_id)::int from org_roles r join users u on u.coach_id = r.coach_id and u.active
                                where r.org = o.slug and r.role <> 'Request') as people
         from organizations o order by lower(o.name)`,
    ),
  ]);
  const use = new Map(perOrg.rows.map((r) => [r.org, r]));
  const list: OrgUse[] = [];
  for (const o of orgs.rows) {
    const has = await orgFeatures(q, o.slug);
    const [c, teams] = await Promise.all([
      coachUse(q, o.slug, now),
      o.slug === "scenic-city" || has.has("team-building") ? rosterTeams(q, o.slug, now, o.slug !== "thunder" || has.has("uniforms")) : Promise.resolve([]),
    ]);
    const done = teams.filter((t) => !t.missing.length).length;
    const u = use.get(o.slug);
    list.push({
      slug: o.slug,
      name: o.name,
      people: o.people,
      active7: u?.active7 ?? 0,
      active30: u?.active30 ?? 0,
      views7: u?.views7 ?? 0,
      coaches: c ? { using: c.using, total: c.total, percent: c.percent } : null,
      rosters: teams.length ? { done, total: teams.length, percent: pct(done, teams.length) } : null,
    });
  }
  list.sort((a, b) => b.active7 - a.active7 || b.people - a.people || a.name.localeCompare(b.name));
  return { ...totals.rows[0], coachesNoEmail: noEmail.rows[0], orgs: list };
}

// ---- Bottlenecks ----

export type Bottleneck = {
  key: string;
  tone: "red" | "amber";
  title: string;
  lines: string[]; // the details (up to a few)
  action: string; // what to do about it
};

export async function bottlenecks(q: Q, now: Date, a: Analytics): Promise<Bottleneck[]> {
  const today = easternDate(now);
  const out: Bottleneck[] = [];
  const leagues = (await q.query<{ org: string; name: string }>("select distinct p.org, o.name from scenic_programs p join organizations o on o.slug = p.org where p.kind = 'League' and p.ends_on >= $1::date", [today])).rows;

  const [scores, support, syncs, slow, nextDays] = await Promise.all([
    q.query<{ org: string; program: string; day: string; n: number }>(
      `select p.org, p.name as program, m.day::text, count(*)::int as n
         from scenic_matchups m join scenic_programs p on p.id = m.program_id and p.kind = 'League'
         join scenic_teams ta on ta.id = m.team_a join scenic_teams tb on tb.id = m.team_b
        where m.day < $1::date and m.score_a is null and m.forfeit is null and m.starts is not null
          and ta.name not like '%(DEV)' and tb.name not like '%(DEV)' and scenic_game_published(m.program_id, m.day, m.team_a)
        group by p.org, p.name, m.day order by m.day desc limit 5`,
      [today],
    ),
    q.query<{ fresh: number; working: number; oldest: Date | null }>(
      "select count(*) filter (where status = 'new')::int as fresh, count(*) filter (where status = 'working')::int as working, min(asked_at) filter (where status = 'new') as oldest from support_questions",
    ),
    q.query<{ name: string; ok: boolean; checked_at: Date | null; message: string | null }>(
      "select name, ok, checked_at, message from sync_status where not ok or checked_at < $1::timestamptz - interval '1 day' order by name",
      [now],
    ),
    q.query<{ sql: string; n: number; total: number; max: number; waited: number }>(
      `select sql, sum(n)::int as n, sum(total_ms)::bigint::int as total, max(max_ms)::int as max, sum(waited)::int as waited
         from slow_spots where day >= $1::date group by sql order by sum(total_ms) desc limit 5`,
      [addDays(today, -7)],
    ),
    q.query<{ org: string; day: string | null }>(
      `select p.org, min(gd.day)::text as day from scenic_programs p join program_game_days pg on pg.program_id = p.id and pg.kind = 'game'
         join game_days gd on gd.id = pg.game_day_id where p.kind = 'League' and gd.day >= $1::date group by p.org`,
      [today],
    ),
  ]);
  const nextOf = new Map(nextDays.rows.map((r) => [r.org, r.day]));

  // Schedules not published for a Game Day this week.
  for (const l of leagues) {
    const due = (await unpublishedEvents(q, l.org, now)).filter((e) => e.day <= addDays(today, 7));
    if (due.length)
      out.push({
        key: `unpublished-${l.org}`,
        tone: due.some((e) => e.day <= addDays(today, 2)) ? "red" : "amber",
        title: `${l.name}: schedules not published for this week`,
        lines: due.map((e) => `${e.program} · ${short(e.day)}${e.bracket ? " (Brackets)" : ""}: ${e.levels.join(" and ")}`),
        action: `Publish them on ${l.name}'s Scheduler (Directors of Scheduling).`,
      });
  }
  // Rosters not complete before the next Game Day.
  for (const l of leagues) {
    const org = a.orgs.find((o) => o.slug === l.org);
    const next = nextOf.get(l.org);
    if (!org?.rosters || org.rosters.done === org.rosters.total || !next) continue;
    const left = Math.round((Date.parse(`${next}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
    if (left > 14) continue;
    out.push({
      key: `rosters-${l.org}`,
      tone: left <= 7 ? "red" : "amber",
      title: `${org.rosters.total - org.rosters.done} of ${org.rosters.total} ${l.name} rosters aren't complete`,
      lines: [`Next Game Day: ${short(next)} (${left === 0 ? "today" : `${left} day${left === 1 ? "" : "s"}`}). Rosters lock after each team's first game.`],
      action: `Send roster reminders: ${l.name}'s Home → of rosters complete → Remind.`,
    });
  }
  // Organizations whose coaches aren't on the app.
  const low = a.orgs.filter((o) => o.coaches && o.coaches.total >= 3 && o.coaches.percent < 40);
  if (low.length)
    out.push({
      key: "coach-use",
      tone: "amber",
      title: `${low.length} organization${low.length === 1 ? "'s" : "s'"} coaches mostly not on the app`,
      lines: low.map((o) => `${o.name}: ${o.coaches!.percent}% (${o.coaches!.using} of ${o.coaches!.total}) in the last 7 days`),
      action: "Send app reminders from each Home's coaches-use card (Remind), and ask their Owners to share their login link.",
    });
  // Coaches who can't be emailed.
  if (a.coachesNoEmail.none)
    out.push({
      key: "no-email",
      tone: pct(a.coachesNoEmail.none, a.coachesNoEmail.total) >= 25 ? "red" : "amber",
      title: `${a.coachesNoEmail.none} of ${a.coachesNoEmail.total} coaches have no email`,
      lines: ["They miss the Season Guide, reminders and code emails; only texts reach them."],
      action: "Ask their organizations to add their emails (each Home's Coaches card), or text them from Remind.",
    });
  // Played games with no score.
  if (scores.rows.length) {
    const n = scores.rows.reduce((s, r) => s + r.n, 0);
    out.push({
      key: "scores",
      tone: "red",
      title: `${n} played game${n === 1 ? "" : "s"} with no score`,
      lines: scores.rows.map((r) => `${r.program} · ${short(r.day)}: ${r.n}`),
      action: "Remind the hosts' Directors of Scores; standings, PI and Game Recaps wait on them.",
    });
  }
  // Support waiting.
  const s = support.rows[0];
  if (s.fresh || s.working)
    out.push({
      key: "support",
      tone: s.fresh ? "red" : "amber",
      title: `${s.fresh} new Support chat${s.fresh === 1 ? "" : "s"}${s.working ? `, ${s.working} being worked on` : ""}`,
      lines: s.oldest ? [`Oldest new one asked ${new Date(s.oldest).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })}.`] : [],
      action: "Answer them: tap ? at the top of any page → New → open a chat → Send, then ✓ Resolved.",
    });
  // Syncs failing or not run.
  if (syncs.rows.length)
    out.push({
      key: "syncs",
      tone: syncs.rows.some((r) => !r.ok) ? "red" : "amber",
      title: "Syncs failing or not run in a day",
      lines: syncs.rows.map((r) => `${r.name}: ${r.ok ? "last checked" : "failed"}${r.checked_at ? ` ${new Date(r.checked_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })}` : ""}${r.message ? `: ${r.message.slice(0, 120)}` : ""}`),
      action: "Check the sheet's sharing and the sync's message (Players page shows the registrations sync).",
    });
  // Slow spots.
  if (slow.rows.length)
    out.push({
      key: "slow",
      tone: slow.rows.some((r) => r.n >= 20 || r.max >= 3000) ? "red" : "amber",
      title: "Slowest spots in the last 7 days",
      lines: slow.rows.map((r) => `${r.n}× · up to ${(r.max / 1000).toFixed(1)} s${r.waited ? ` · waited for a connection ${r.waited}×` : ""} · ${r.sql.slice(0, 90)}`),
      action: "Ask Claude to speed up the top one (an index, fewer queries, or reading it once per page).",
    });
  return out.sort((x, y) => (x.tone === y.tone ? 0 : x.tone === "red" ? -1 : 1));
}

// ---- To do ----

export type Todo = { id: string; text: string; note: string | null; addedBy: string; addedAt: string; doneBy: string | null; doneAt: string | null };

export async function todos(q: Q): Promise<Todo[]> {
  const r = await q.query<{ id: string; text: string; note: string | null; added_by: string; added_at: Date; done_by: string | null; done_at: Date | null }>(
    "select id::text, text, note, added_by, added_at, done_by, done_at from platform_todos order by done_at is not null, case when done_at is null then position end, done_at desc",
  );
  return r.rows.map((t) => ({ id: t.id, text: t.text, note: t.note, addedBy: t.added_by, addedAt: t.added_at.toISOString(), doneBy: t.done_by, doneAt: t.done_at?.toISOString() ?? null }));
}

type Result = { ok: true } | { ok: false; message: string };
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

// CourtCaptain staff: add an item (at the end), tick it done (or undo), move it up or down, or delete it.
export async function changeTodo(
  deps: Deps,
  viewer: SessionUser,
  change: { add: { text: unknown; note?: unknown } } | { done: unknown; value: boolean } | { move: unknown; dir: "up" | "down" } | { remove: unknown },
): Promise<Result> {
  if (!(await isPlatformAdmin(deps.pool, viewer.coachId))) return { ok: false, message: "CourtCaptain staff only." };
  const q = deps.pool;
  if ("add" in change) {
    const text = clean(change.add.text, 300);
    if (!text) return { ok: false, message: "Type what needs doing." };
    const note = clean(change.add.note, 1000) || null;
    await q.query(
      "insert into platform_todos (text, note, position, added_by, added_at) values ($1, $2, coalesce((select max(position) from platform_todos), 0) + 1, $3, $4)",
      [text, note, by(viewer), deps.now()],
    );
    return { ok: true };
  }
  if ("done" in change) {
    if (!isId(change.done)) return { ok: false, message: "That item no longer exists." };
    await q.query(
      change.value ? "update platform_todos set done_by = $2, done_at = $3 where id = $1" : "update platform_todos set done_by = null, done_at = null where id = $1",
      change.value ? [change.done, by(viewer), deps.now()] : [change.done],
    );
    return { ok: true };
  }
  if ("move" in change) {
    if (!isId(change.move)) return { ok: false, message: "That item no longer exists." };
    // Swap with the open item above or below (in a transaction, so two staff moving at once can't tangle the order).
    const c = await q.connect();
    try {
      await c.query("begin");
      const open = (await c.query<{ id: string; position: number }>("select id::text, position from platform_todos where done_at is null order by position for update")).rows;
      const i = open.findIndex((t) => t.id === change.move);
      const j = change.dir === "up" ? i - 1 : i + 1;
      if (i >= 0 && j >= 0 && j < open.length) {
        await c.query("update platform_todos set position = $2 where id = $1", [open[i].id, open[j].position]);
        await c.query("update platform_todos set position = $2 where id = $1", [open[j].id, open[i].position]);
      }
      await c.query("commit");
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
    return { ok: true };
  }
  if (!isId(change.remove)) return { ok: false, message: "That item no longer exists." };
  await q.query("delete from platform_todos where id = $1", [change.remove]);
  return { ok: true };
}

// ---- Next steps ----

// Pure: what to do next, most pressing first: each bottleneck's action (red first), then the top open To do items.
export function nextSteps(b: Bottleneck[], t: Todo[]): { text: string; why: string; tone: "red" | "amber" | "zinc" }[] {
  return [
    ...b.map((x) => ({ text: x.action, why: x.title, tone: x.tone })),
    ...t
      .filter((x) => !x.doneAt)
      .slice(0, 3)
      .map((x) => ({ text: x.text, why: "From your To do list", tone: "zinc" as const })),
  ];
}

// Everything for the page's health cards. Null: not CourtCaptain staff.
export async function platformHealth(deps: Deps, viewer: SessionUser) {
  if (!(await isPlatformAdmin(deps.pool, viewer.coachId))) return null;
  const now = deps.now();
  const a = await analytics(deps.pool, now);
  const [b, t] = await Promise.all([bottlenecks(deps.pool, now, a), todos(deps.pool)]);
  return { analytics: a, bottlenecks: b, todos: t, next: nextSteps(b, t) };
}
