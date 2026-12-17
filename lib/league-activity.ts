// League activity (Earl, Dec 14; migration 264): the database records every registration, date added or dropped,
// sit-out (and undo), take-out and withdrawal in league_activity. Every 15 minutes (the weekly-emails job) the new ones go
// to Earl in one email, each new registration with its details; Sunday at 12:00 AM Eastern, a summary of the week.
// Only Earl gets them (Earl, Dec 14: "Send the registration emails only to me").
import type { Mail } from "./email";
import { PLACE_SQL } from "./scenic-games";
import { leagueEntry } from "./scenic-programs";
import { gradeLabel, gradeRange } from "./scenic-teams";
import type { Queryable } from "./sql";
import { localParts, zonedTime } from "./time";

export const ACTIVITY_TO = "9913694"; // Earl's login (their email is read from the user record when sending)

// Who is doing the next delete in this transaction (a delete row has no "by" column): the log's trigger reads it.
export async function noteWho(q: Pick<Queryable, "query">, viewer: { firstName: string; lastName: string }): Promise<void> {
  await q.query("select set_config('app.by', $1, true)", [`${viewer.firstName} ${viewer.lastName}`.trim()]);
}

export type ActivityKind = "registered" | "withdrew" | "taken_out" | "put_back" | "date_added" | "date_dropped" | "sit_out" | "sit_out_undone";
// A sit-out's games that day as they were when it sat out (migration 267): opponent (null: TBD), court and start once
// placed on the Grid, whether it was scored.
export type SitOutGame = { id: string; opponent: string | null; court: string | null; starts: string | null; scored: boolean };
export type Activity = {
  id: string;
  programId: string;
  program: string;
  teamId: string;
  team: string;
  kind: ActivityKind;
  day: string | null;
  by: string | null;
  at: string;
  games?: SitOutGame[] | null;
};

const shortDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const dayText = (d: string | null) => (d === "brackets" ? "the Brackets" : d ? shortDay(d) : "");
const when = (t: string) =>
  new Date(t).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// What happened, in words ("Sit out Sat, Dec 19").
// `noDay`: in a list for that day already ("Sit out").
export function activityText(a: Pick<Activity, "kind" | "day">, noDay = false): string {
  if (noDay) return { date_added: "Added", date_dropped: "Dropped", sit_out: "Sit out", sit_out_undone: "Sit out undone" }[a.kind as string] ?? activityText(a);
  switch (a.kind) {
    case "registered":
      return "Registered";
    case "withdrew":
      return "Withdrew from the League";
    case "taken_out":
      return "Taken out of the League";
    case "put_back":
      return "Put back in the League";
    case "date_added":
      return `Added ${dayText(a.day)}`;
    case "date_dropped":
      return `Dropped ${dayText(a.day)}`;
    case "sit_out":
      return `Sit out ${dayText(a.day)}`;
    case "sit_out_undone":
      return `Playing ${dayText(a.day)} again (Sit out undone)`;
  }
}

// A registered team's details, read now: its club, division, what it registered for, price and payment.
export type RegDetails = { club: string; division: string; what: string; bracket: boolean; cents: number; paid: boolean; payLaterDue: string | null; registeredBy: string; registeredAt: string };
export async function regDetails(q: Pick<Queryable, "query">, programId: string, teamId: string): Promise<RegDetails | null> {
  const r = (
    await q.query<{ club: string | null; gender: string; low: number; high: number; grade: number; level: string; pool: string; paid: boolean; later: boolean; due: string | null; by: string; at: string }>(
      `select coalesce(org.name, case when st.thunder_team_id is not null then 'Thunder' end, pa.name) as club,
              d.gender, d.grade_low as low, d.grade_high as high, g.grade, g.level, o.name as pool, r.paid,
              r.pay_later_at is not null as later, r.pay_later_due::text as due, r.registered_by as by, r.registered_at::text as at
         from scenic_registrations r join scenic_teams st on st.id = r.team_id
         left join org_teams ot on ot.id = st.org_team_id left join organizations org on org.slug = ot.org
         left join partners pa on pa.id = st.partner_id
         join scenic_pools o on o.id = r.pool_id join scenic_grade_groups g on g.id = o.group_id join scenic_divisions d on d.id = g.division_id
        where r.program_id = $1 and r.team_id = $2`,
      [programId, teamId],
    )
  ).rows[0];
  if (!r) return null;
  const e = (await leagueEntry(q, programId, teamId)).entry;
  return {
    club: r.club ?? "—",
    division: `${r.gender} ${gradeRange(r.low, r.high)} · ${gradeLabel(r.grade, r.grade)} ${r.level} · ${r.pool}`,
    what: e?.allSeason ? "ALL Season" : e?.days.length ? e.days.map((x) => shortDay(x.date)).join(", ") : "No dates yet",
    bracket: !!e?.bracket,
    cents: e?.feeCents ?? 0,
    paid: r.paid,
    payLaterDue: !r.paid && r.later ? r.due : null,
    registeredBy: r.by,
    registeredAt: r.at,
  };
}

const detailLines = (d: RegDetails) => [
  `  Club: ${d.club}`,
  `  Division: ${d.division}`,
  `  Registered for: ${d.what}${d.bracket ? " + Brackets" : ""}`,
  `  Price: ${money(d.cents)} · ${d.paid ? "Paid" : d.payLaterDue ? `Pay later, due ${shortDay(d.payLaterDue)}` : "Not paid yet"}`,
];

const ROWS = `select a.id::text, a.program_id::text as "programId", p.name as program, a.team_id::text as "teamId", a.team, a.kind, a.day,
                     a.by_name as by, a.at::text, a.games
                from league_activity a join scenic_programs p on p.id = a.program_id`;

async function earlEmail(q: Pick<Queryable, "query">): Promise<string | null> {
  return (await q.query<{ email: string | null }>("select email from users where coach_id = $1 and active", [ACTIVITY_TO])).rows[0]?.email ?? null;
}

// A sit-out's games that day (Earl, Dec 17): which game it was, where and when, and what became of it since.
const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
async function gameLines(q: Pick<Queryable, "query">, a: Activity): Promise<string[]> {
  const games = a.games ?? [];
  const still = new Set(
    (await q.query<{ id: string }>("select id::text from scenic_matchups where id = any($1::bigint[])", [games.map((g) => g.id)])).rows.map((r) => r.id),
  );
  const out: string[] = [];
  for (const g of games) {
    let where = "not on the Grid yet";
    if (g.court && g.starts && a.day && /^\d{4}-\d{2}-\d{2}$/.test(a.day)) {
      const p = (
        await q.query<{ gym: string | null; court: string | null }>(
          `select place.gym, place.court from (select $1::text as court_key, $2::bigint as program_id, $3::date as day) m ${PLACE_SQL}`,
          [g.court, a.programId, a.day],
        )
      ).rows[0];
      where = `${clock(g.starts)}${p?.gym ? ` at ${p.gym}${p.court ? `, ${p.court}` : ""}` : ""}`;
    } else if (g.starts) where = clock(g.starts);
    const now = g.scored
      ? "already scored: it stays"
      : !still.has(g.id)
        ? "taken off the schedule"
        : g.opponent
          ? `still on the schedule: ${g.opponent} needs a new opponent (Matchups)`
          : "still on the schedule vs TBD (Matchups)";
    out.push(`    Had a game: vs ${g.opponent ?? "TBD"} · ${where} → ${now}`);
  }
  return out;
}

// The email for some activity: by League, then team, each change with who and when; new registrations with details.
export async function activityEmail(q: Pick<Queryable, "query">, rows: Activity[], appUrl: string): Promise<{ subject: string; text: string }> {
  const regs = rows.filter((a) => a.kind === "registered").length;
  const sits = rows.filter((a) => a.kind === "sit_out").length;
  const outs = rows.filter((a) => a.kind === "withdrew" || a.kind === "taken_out" || a.kind === "date_dropped").length;
  const parts = [regs && plural(regs, "new registration"), sits && plural(sits, "sit-out"), outs && plural(outs, "withdrawal")].filter(Boolean);
  const subject = `League activity: ${parts.length ? parts.join(", ") : plural(rows.length, "change")}`;
  const lines: string[] = [];
  for (const program of [...new Set(rows.map((a) => a.program))]) {
    lines.push(`${program}`, "");
    const mine = rows.filter((a) => a.program === program);
    for (const teamId of [...new Set(mine.map((a) => a.teamId))]) {
      const t = mine.filter((a) => a.teamId === teamId);
      lines.push(t[0].team);
      for (const a of t) {
        lines.push(`- ${activityText(a)} · ${a.by ?? "—"} · ${when(a.at)}`);
        if (a.kind === "sit_out" && a.games?.length) lines.push(...(await gameLines(q, a)));
      }
      if (t.some((a) => a.kind === "registered")) {
        const d = await regDetails(q, t[0].programId, teamId);
        if (d) lines.push(...detailLines(d));
      }
      lines.push("");
    }
  }
  lines.push(`Open the Scheduler: ${appUrl}/org/scenic-city/scheduler`);
  return { subject, text: lines.join("\n") };
}

// The Sunday summary: the week's registrations (by club, with totals) and its other changes.
export async function weeklySummary(q: Pick<Queryable, "query">, from: Date, to: Date, appUrl: string): Promise<{ subject: string; text: string }> {
  const regs = (
    await q.query<{ programId: string; program: string; teamId: string; team: string }>(
      `select r.program_id::text as "programId", p.name as program, r.team_id::text as "teamId", st.name as team
         from scenic_registrations r join scenic_programs p on p.id = r.program_id and p.kind = 'League' join scenic_teams st on st.id = r.team_id
        where r.registered_at >= $1 and r.registered_at < $2 and r.removed_at is null
        order by p.name, lower(st.name)`,
      [from, to],
    )
  ).rows;
  const other = (await q.query<Activity>(`${ROWS} where a.at >= $1 and a.at < $2 and a.kind <> 'registered' order by a.program_id, lower(a.team), a.at`, [from, to])).rows;
  const range = `${shortDay(from.toISOString().slice(0, 10))} – ${shortDay(new Date(to.getTime() - 86_400_000).toISOString().slice(0, 10))}`;
  const lines: string[] = [`Week of ${range}`, ""];
  let total = 0;
  let paid = 0;
  for (const program of [...new Set(regs.map((r) => r.program))]) {
    const mine = regs.filter((r) => r.program === program);
    const withDetails = [];
    for (const r of mine) withDetails.push({ ...r, d: await regDetails(q, r.programId, r.teamId) });
    lines.push(`${program}: ${plural(mine.length, "new registration")}`);
    for (const club of [...new Set(withDetails.map((r) => r.d?.club ?? "—"))].sort()) {
      const teams = withDetails.filter((r) => (r.d?.club ?? "—") === club);
      lines.push("", `${club} (${teams.length})`);
      for (const r of teams) {
        const d = r.d;
        if (!d) continue;
        total += d.cents;
        if (d.paid) paid += d.cents;
        lines.push(`- ${r.team} · ${d.what}${d.bracket ? " + Brackets" : ""} · ${money(d.cents)} ${d.paid ? "Paid" : d.payLaterDue ? `due ${shortDay(d.payLaterDue)}` : "not paid"}`);
      }
    }
    lines.push("");
  }
  if (!regs.length) lines.push("No new registrations this week.", "");
  else lines.push(`Total: ${plural(regs.length, "team")} · ${money(total)} (${money(paid)} paid, ${money(total - paid)} still due)`, "");
  if (other.length) {
    lines.push("Other changes:");
    for (const a of other) lines.push(`- ${a.team}: ${activityText(a)} · ${a.by ?? "—"} · ${when(a.at)}`);
    lines.push("");
  }
  lines.push(`Open the Scheduler: ${appUrl}/org/scenic-city/scheduler`);
  return { subject: `League weekly summary (${range}): ${plural(regs.length, "new registration")}`, text: lines.join("\n") };
}

// The Sunday (YYYY-MM-DD, Eastern) of the week `now` is in, and Sunday 12:00 AM Eastern `back` weeks before it.
const ymd = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
export function sundayOf(now: Date): string {
  const p = localParts(now);
  return ymd(p.year, p.month, p.day - p.weekday);
}
export function sundayStart(sunday: string, back = 0): Date {
  const [y, m, d] = sunday.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d - 7 * back));
  return zonedTime(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate());
}

type SendDeps = { pool: Pick<Queryable, "query">; now: () => Date; sendMail: (m: Mail) => Promise<void>; appUrl: string };

// Every 15 minutes (app/api/jobs/weekly-emails): the new activity in one email; on Sunday, the week's summary once.
export async function runActivityEmails(deps: SendDeps): Promise<{ changes: number; summary: boolean }> {
  const now = deps.now();
  const to = await earlEmail(deps.pool);
  let changes = 0;
  let summary = false;
  if (!to) return { changes, summary };
  // Claim what's new (one statement: two runs at once never send the same change twice).
  const claimed = (
    await deps.pool.query<{ id: string }>(
      `update league_activity set emailed_at = $1 where id in (select id from league_activity where emailed_at is null order by id limit 300 for update skip locked) returning id::text`,
      [now],
    )
  ).rows.map((r) => r.id);
  if (claimed.length) {
    const rows = (await deps.pool.query<Activity>(`${ROWS} where a.id = any($1::bigint[]) order by a.program_id, a.id`, [claimed])).rows;
    try {
      const m = await activityEmail(deps.pool, rows, deps.appUrl);
      await deps.sendMail({ to, ...m });
      changes = rows.length;
    } catch (e) {
      console.error("League activity email failed:", e);
      await deps.pool.query("update league_activity set emailed_at = null where id = any($1::bigint[])", [claimed]); // next run tries again
    }
  }
  // Sunday (from 12:00 AM Eastern): the week before, once.
  if (localParts(now).weekday === 0) {
    const week = sundayOf(now);
    const claimedWeek = await deps.pool.query("insert into league_activity_digests (week, sent_at) values ($1::date, $2) on conflict do nothing", [week, now]);
    if (claimedWeek.rowCount) {
      try {
        await deps.sendMail({ to, ...(await weeklySummary(deps.pool, sundayStart(week, 1), sundayStart(week), deps.appUrl)) });
        summary = true;
      } catch (e) {
        console.error("League weekly summary failed:", e);
        await deps.pool.query("update league_activity_digests set error = $2 where week = $1::date", [week, String(e instanceof Error ? e.message : e).slice(0, 300)]);
      }
    }
  }
  return { changes, summary };
}

// The Scheduler's 📋 Entries & sit-outs (Schedulers): a League's activity, newest first (up to 1,000).
export async function activityLog(q: Pick<Queryable, "query">, programId: string): Promise<Activity[]> {
  return (await q.query<Activity>(`${ROWS} where a.program_id = $1 order by a.at desc, a.id desc limit 1000`, [programId])).rows;
}
