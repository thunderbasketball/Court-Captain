// Coaches confirm their week's games (SPEC.md section 14): within 96 hours of a Head Coach's, Assistant Coach's or Team Manager's next published
// League game, their games this week (today and the 6 days after, every team they coach) pop up on any page until they
// tap the green ✓. Each game is then kept as seen with what it was (day, time, court, opponent, home/away); a game that
// changes, or a new one, pops the week up again. Home's Metrics (an organization's Owners and Admins, its own teams; a
// League's, every team in its current Leagues) show how many coaches with a game in the next 96 hours have confirmed.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { CONFIRMERS_SQL } from "./coach-checkin";
import { byOrgTeamPerson, whenLabel, type CoachUse, type PersonRow } from "./coach-use";
import { scheduledGames, type ScheduledGame } from "./scenic-games";
import { confirmReach } from "./confirm-reach";
import { confirmText, loginLink } from "./confirm-text";
import { withTx, type Queryable } from "./sql";
import { INFO } from "./game-confirm-sides";
import { easternDate } from "./time";

type Q = Pick<Queryable, "query">;
type Deps = { pool: Pool; now: () => Date };

export const CONFIRM_HOURS = 96;
// Game confirmations' group for teams with no organization of their own (listed last).
export const NO_ORG = "No organization (from FastBreak)";

// The League teams whose games a coach or Team Manager confirms ($1: their coach id), wherever the team is kept.
const MY_TEAMS = `select k.team from (${CONFIRMERS_SQL}) k where k.coach = $1`;

// The published games this week ($2: today, Eastern) of the teams given: when each starts and what it is ("info": a
// change to any part pops it up again). A day the team was taken out of doesn't count.
const WEEK = (teams: string) => `
  select x.me as team, m.id as matchup, (m.day + coalesce(m.starts, time '00:00')) at time zone 'America/New_York' as at,
         ${INFO} as info
    from scenic_matchups m
    cross join lateral (values (m.team_a, m.team_b, 'a'), (m.team_b, m.team_a, 'b')) x (me, other, side)
   where x.me in (${teams}) and m.day between $2::date and $2::date + 6
     and scenic_game_published(m.program_id, m.day, m.team_a)
     and not exists (select 1 from scenic_team_off o where o.program_id = m.program_id and o.team_id = x.me and o.off in (m.day::text, 'program'))`;

// changed: seen before, different now; added: new since they confirmed this week's games
export type WeekGame = ScheduledGame & { team: string; changed: boolean; added?: boolean };
export type WeekToConfirm = { games: WeekGame[]; change: boolean }; // change: a game changed or was added after they confirmed

type Row = { team: string; matchup: string; at: Date; info: string; seen: string | null };

async function myWeek(q: Q, coachId: string, now: Date): Promise<Row[]> {
  return (
    await q.query<Row>(
      `with w as (${WEEK(MY_TEAMS)})
       select w.team::text, w.matchup::text, w.at, w.info, s.info as seen
         from w left join coach_game_seen s on s.coach_id = $1 and s.matchup_id = w.matchup`,
      [coachId, easternDate(now)],
    )
  ).rows;
}

// Pure: whether the week pops up: a game starts within the next 96 hours, and a game this week isn't seen as it is now.
export function needsConfirm(rows: readonly { at: Date; info: string; seen: string | null }[], now: Date): boolean {
  const t = now.getTime();
  const soon = rows.some((r) => r.at.getTime() >= t && r.at.getTime() <= t + CONFIRM_HOURS * 3_600_000);
  return soon && rows.some((r) => r.seen !== r.info);
}

// Whether the coach's week pops up now ("confirm") or not ("none"): one quick read, for the check a page makes when a
// coach comes back to it (app/AppHeader.tsx, app/LiveRefresh.tsx). Matches weekToConfirm: "confirm" exactly when it isn't null.
export async function confirmStamp(q: Q, viewer: SessionUser, now: Date): Promise<"confirm" | "none"> {
  if (viewer.actingBy) return "none";
  return needsConfirm(await myWeek(q, viewer.coachId, now), now) ? "confirm" : "none";
}

// For phone notifications (lib/push-reminders.ts): whether this coach's week pops up now, and if so its Game Days, the
// team names and whether they'd confirmed some of it before (a game changed or was added since). Null: nothing to ask.
export async function confirmDue(q: Q, coachId: string, now: Date): Promise<{ days: string[]; teams: string[]; change: boolean; unseen: string[] } | null> {
  const rows = await myWeek(q, coachId, now);
  if (!needsConfirm(rows, now)) return null;
  const days = [...new Set(rows.map((r) => easternDate(r.at)))].sort();
  const names = await q.query<{ name: string }>("select name from scenic_teams where id = any($1::bigint[]) order by name", [[...new Set(rows.map((r) => r.team))]]);
  return {
    days,
    teams: names.rows.map((r) => r.name),
    change: rows.some((r) => r.seen !== null),
    unseen: rows.filter((r) => r.seen !== r.info).map((r) => `${r.matchup}:${r.info}`).sort(),
  };
}

// A public page on a device whose coach's login has run out (lib/device-coach; the coach id is from the signed cookie, not
// a login): whether their week's games need confirming, with only their first name and where they log in (their team's
// organization's login page, else the main one). Null: nothing to ask, or not an active user.
export async function deviceConfirm(q: Q, coachId: string, now: Date): Promise<{ first: string; login: string } | null> {
  const rows = await myWeek(q, coachId, now);
  if (!needsConfirm(rows, now)) return null;
  return deviceLogin(q, coachId, rows.map((x) => x.team));
}

// A device's coach (lib/device-coach): their first name and where they log in (the first of these teams' organization's
// login page, else the main one). Null: not an active user. Also for the officiating ratings (lib/official-ratings).
export async function deviceLogin(q: Q, coachId: string, teams: string[]): Promise<{ first: string; login: string } | null> {
  const r = await q.query<{ first: string; org: string | null }>(
    `select u.first_name as first,
            (select coalesce(pa.org_slug, ot.org, case when st.thunder_team_id is not null then 'thunder' end)
               from scenic_teams st left join partners pa on pa.id = st.partner_id left join org_teams ot on ot.id = st.org_team_id
              where st.id = any($2::bigint[])
                and coalesce(pa.org_slug, ot.org, case when st.thunder_team_id is not null then 'thunder' end) is not null
              order by st.id limit 1) as org
       from users u where u.coach_id = $1 and u.active`,
    [coachId, [...new Set(teams)]],
  );
  const u = r.rows[0];
  if (!u) return null;
  return { first: u.first ?? "", login: u.org && /^[a-z0-9-]+$/.test(u.org) ? `/login/${u.org}` : "/login" };
}

// The coach's week to confirm (null: nothing to confirm now). By day and time.
export async function weekToConfirm(q: Q, viewer: SessionUser, now: Date): Promise<WeekToConfirm | null> {
  if (viewer.actingBy) return null; // never while someone views as them
  const rows = await myWeek(q, viewer.coachId, now);
  if (!needsConfirm(rows, now)) return null;
  const teams = [...new Set(rows.map((r) => r.team))];
  const [games, names] = await Promise.all([
    scheduledGames(q as Pool, teams),
    q.query<{ id: string; name: string }>("select id::text, name from scenic_teams where id = any($1::bigint[])", [teams]),
  ]);
  const name = new Map(names.rows.map((t) => [t.id, t.name]));
  const row = new Map(rows.map((r) => [`${r.team}:${r.matchup}`, r]));
  const confirmedBefore = rows.some((r) => r.seen !== null); // they'd confirmed this week's games (some version)
  const out: WeekGame[] = [];
  for (const [team, list] of Object.entries(games))
    for (const g of list) {
      const r = row.get(`${team}:${g.id}`);
      if (r) out.push({ ...g, team: name.get(team) ?? "", changed: r.seen !== null && r.seen !== r.info, added: confirmedBefore && r.seen === null });
    }
  out.sort((a, b) => a.date.localeCompare(b.date) || (a.starts ?? "99").localeCompare(b.starts ?? "99") || a.team.localeCompare(b.team));
  return { games: out, change: out.some((g) => g.changed || g.added) };
}

// The green ✓: every game of the coach's week is seen as it is now (read again here, never from the browser).
export async function confirmWeek(deps: Deps, viewer: SessionUser): Promise<{ ok: true } | { ok: false; message: string }> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  await withTx(deps.pool, async (q) => {
    const rows = await myWeek(q, viewer.coachId, deps.now());
    if (!rows.length) return;
    await q.query(
      `insert into coach_game_seen (coach_id, matchup_id, info, seen_at)
       select $1, x.m, x.i, $4 from unnest($2::bigint[], $3::text[]) as x (m, i)
       on conflict (coach_id, matchup_id) do update set info = excluded.info, seen_at = excluded.seen_at`,
      [viewer.coachId, rows.map((r) => r.matchup), rows.map((r) => r.info), deps.now()],
    );
  });
  return { ok: true };
}

// Home's Metrics: of the coaches whose team (one of the organization's, or in its current Leagues) plays in the next 96
// hours, how many have confirmed their week (every game of those teams this week seen as it is now). By team, fewest
// first; `waiting` names who hasn't yet (by last name).
// `parts`: by organization, each opening to its teams, each to its coaches with when they confirmed (their latest ✓). Null: no such coach.
export type WeekConfirmed = CoachUse & { waiting: { name: string; teams: string[] }[] };
export async function weekConfirmed(q: Q, org: string, now: Date): Promise<WeekConfirmed | null> {
  const r = await q.query<PersonRow>(
    `with t as (
       select st.id from scenic_teams st left join org_teams ot on ot.id = st.org_team_id left join partners pa on pa.id = st.partner_id
        where ot.org = $1 or ($1 = 'thunder' and st.thunder_team_id is not null) or pa.org_slug = $1
           or exists (select 1 from scenic_registrations r join scenic_programs p on p.id = r.program_id
                       where r.team_id = st.id and r.removed_by is null and p.org = $1 and p.ends_on >= $2::date)),
     w as (${WEEK("select id from t")}),
     soon as (select distinct team from w where at between $3::timestamptz and $3::timestamptz + make_interval(hours => ${CONFIRM_HOURS})),
     k as (${CONFIRMERS_SQL})
     select distinct u.coach_id as coach, u.first_name as first, u.last_name as last, st.name as team, st.id::text as "teamId",
            coalesce(pa2.name, (select o.name from organizations o where o.slug = ot2.org),
                     case when st.thunder_team_id is not null then (select o.name from organizations o where o.slug = 'thunder') end, 'Solo teams') as org,
            not exists (select 1 from w left join coach_game_seen s on s.coach_id = u.coach_id and s.matchup_id = w.matchup
                         where w.team = k.team and s.info is distinct from w.info) as done,
            (select max(s.seen_at) from w join coach_game_seen s on s.coach_id = u.coach_id and s.matchup_id = w.matchup where w.team = k.team) as at
       from k join soon on soon.team = k.team join users u on u.coach_id = k.coach and u.active
       join scenic_teams st on st.id = k.team left join partners pa2 on pa2.id = st.partner_id left join org_teams ot2 on ot2.id = st.org_team_id`,
    [org, easternDate(now), now],
  );
  if (!r.rows.length) return null;
  const coaches = new Map<string, { name: string; last: string; first: string; teams: string[]; done: boolean }>();
  for (const x of r.rows) {
    const c = coaches.get(x.coach) ?? coaches.set(x.coach, { name: `${x.first} ${x.last}`, last: x.last, first: x.first, teams: [], done: true }).get(x.coach)!;
    c.teams.push(x.team);
    c.done &&= x.done;
  }
  const pct = (a: number, b: number) => Math.round((a * 100) / b);
  const all = [...coaches.values()];
  const using = all.filter((c) => c.done).length;
  return {
    using,
    total: all.length,
    percent: pct(using, all.length),
    by: "organization",
    parts: byOrgTeamPerson(r.rows),
    waiting: all
      .filter((c) => !c.done)
      .sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first))
      .map((c) => ({ name: c.name, teams: [...new Set(c.teams)].sort((a, b) => a.localeCompare(b)) })),
  };
}

// This week's confirmations by team (Earl, Dec 10): every team (one of the organization's, or in its current Leagues)
// with a published game today or in the 6 days after. Confirmed: one of its Head or Assistant Coaches has seen every one
// of its games this week as it is now; when: the first such coach's latest ✓. Each with its staff (coaches, Team Manager,
// Team Parent), their cells for 💬 Text team staff, and when each was last in the app (login or a page visit).
// `reach` (a Head or Assistant Coach of a team not confirmed): how the app last reached them and when it tries next.
export type CoachReach = {
  posted: string | null; // when their games were first posted (null: no game left this week)
  asks: string | null; // when the pop-up went up in the app (null: as they were posted)
  up: boolean; // it's up now (else it goes up then)
  opened: boolean; // they've been in the app since it went up, or since the change
  confirmedAt: string | null; // their own latest ✓ on these games (as they were then)
  changed: { at: string | null; what: string[] } | null; // the latest real change since they were posted
  email: string | null;
  emailedAt: string | null; // the last confirm email to it
  emailedBefore: boolean; // it went before the change
  next: string | null; // the next one (null: none before their games)
  emailsOn: boolean; // the League's Confirm your schedule email is on
};
// confirmed (a coach or Team Manager, Dec 12): their latest ✓ on this week's games ("now": it covers them as they are now;
// "before": a game changed since), null if they haven't; not set for a Team Parent.
export type WeekStaff = {
  name: string;
  role: string;
  cell: string | null;
  lastIn: string | null;
  confirmed?: { at: string; now: boolean } | null;
  reach?: CoachReach;
};
export type WeekTeam = { teamId: string; team: string; org: string; firstGame: string; posted: string | null; confirmedAt: string | null; confirmed: boolean; staff: WeekStaff[]; link: string; text: string }; // text: what 💬 opens with (lib/confirm-text); link: its organization's login
export async function weekTeams(q: Q, org: string, now: Date): Promise<WeekTeam[]> {
  const r = await q.query<Omit<WeekTeam, "staff" | "firstGame" | "posted" | "confirmedAt" | "link" | "text"> & { slug: string; firstGame: Date; confirmedAt: Date | null; doneBy: string[] | null }>(
    `with t as (
       select st.id from scenic_teams st left join org_teams ot on ot.id = st.org_team_id left join partners pa on pa.id = st.partner_id
        where ot.org = $1 or ($1 = 'thunder' and st.thunder_team_id is not null) or pa.org_slug = $1
           or exists (select 1 from scenic_registrations r join scenic_programs p on p.id = r.program_id
                       where r.team_id = st.id and r.removed_by is null and p.org = $1 and p.ends_on >= $2::date)),
     w as (${WEEK("select id from t")}),
     wt as (select team, min(at) as first from w group by team),
     k as (${CONFIRMERS_SQL}),
     kc as (
       select k.team, k.coach,
              not exists (select 1 from w left join coach_game_seen s on s.coach_id = k.coach and s.matchup_id = w.matchup
                           where w.team = k.team and s.info is distinct from w.info) as done,
              (select max(s.seen_at) from w join coach_game_seen s on s.coach_id = k.coach and s.matchup_id = w.matchup where w.team = k.team) as at
         from k join wt on wt.team = k.team)
     select st.id::text as "teamId", st.name as team, wt.first as "firstGame",
            -- The stand-in "FastBreak" club (teams brought in from FastBreak before their clubs were kept) isn't an
            -- organization (Earl, Dec 11): its teams show as having none.
            coalesce(case when pa.name = 'FastBreak' and pa.created_by = 'FastBreak' then '${NO_ORG}' else pa.name end, (select o.name from organizations o where o.slug = ot.org),
                     case when st.thunder_team_id is not null then (select o.name from organizations o where o.slug = 'thunder') end, 'Solo teams') as org,
            coalesce(pa.org_slug, ot.org, case when st.thunder_team_id is not null then 'thunder' end, $1) as slug,
            exists (select 1 from kc where kc.team = st.id and kc.done) as confirmed,
            (select min(kc.at) from kc where kc.team = st.id and kc.done) as "confirmedAt",
            (select array_agg(kc.coach) from kc where kc.team = st.id and kc.done) as "doneBy"
       from wt join scenic_teams st on st.id = wt.team
       left join partners pa on pa.id = st.partner_id left join org_teams ot on ot.id = st.org_team_id
      -- Only once its coaches are asked (Earl, Dec 13: not on Home until it's useful): its first game within 96 hours.
      where wt.first <= $3::timestamptz + make_interval(hours => ${CONFIRM_HOURS})
      order by wt.first, lower(st.name)`,
    [org, easternDate(now), now],
  );
  if (!r.rows.length) return [];
  const ids = r.rows.map((x) => x.teamId);
  const s = await q.query<{ team: string; coach: string | null; first: string; last: string; role: string; cell: string | null; last_in: Date | null; email: string | null; login: boolean }>(
    `with staff as (
       select st.id as team, st.coach_id as coach, 'HeadCoach' as role, null::text as first, null::text as last, null::text as cell
         from scenic_teams st where st.id = any($1::bigint[]) and st.coach_id is not null
       union all
       select s.team_id, s.coach_id, s.role, s.first_name, s.last_name, s.cell from scenic_team_staff s where s.team_id = any($1::bigint[])
       union all
       select st.id, c.coach_id, c.role, null, null, null from scenic_teams st join org_team_coaches c on c.team_id = st.org_team_id where st.id = any($1::bigint[])
       union all
       select st.id, s.coach_id, s.role, null, null, null from scenic_teams st join team_staff s on s.team_id = st.thunder_team_id where st.id = any($1::bigint[]))
     select distinct on (x.team, coalesce(x.coach, x.cell, x.first || x.last)) x.team::text, x.coach, coalesce(u.first_name, x.first) as first,
            coalesce(u.last_name, x.last) as last, x.role, coalesce(u.cell, x.cell) as cell,
            greatest(u.last_login_at, v.hour) as last_in, u.email, coalesce(u.active, false) as login
       from staff x left join users u on u.coach_id = x.coach
       left join (select v.coach_id, max(v.hour) as hour from site_visits v
                   where v.coach_id in (select coach from staff where coach is not null) group by v.coach_id) v on v.coach_id = x.coach
      order by x.team, coalesce(x.coach, x.cell, x.first || x.last),
               case x.role when 'HeadCoach' then 1 when 'AsstCoach' then 2 when 'AsstCoach2' then 2 when 'Manager' then 3 else 4 end`,
    [ids],
  );
  const all = (
    await q.query<{ team: string; matchup: string; at: Date }>(`select w.team::text, w.matchup::text, w.at from (${WEEK("select unnest($1::bigint[])")}) w`, [ids, easternDate(now)])
  ).rows;
  const open = new Set(r.rows.filter((x) => !x.confirmed).map((x) => x.teamId));
  const done = new Set(r.rows.flatMap((x) => (x.doneBy ?? []).map((c) => `${x.teamId}|${c}`)));
  // Each team's own games this week, as its text says them.
  const week = new Set(all.map((g) => `${g.team}:${g.matchup}`));
  const schedule = await scheduledGames(q, ids);
  // Every team's (Dec 12: when its games were posted and each one's ✓, confirmed or not); how the app reached them, only
  // for teams not confirmed.
  const reach = await confirmReach(q, all, CONFIRM_HOURS, now);
  const confirms = (role: string) => ["HeadCoach", "AsstCoach", "AsstCoach2", "Manager"].includes(role);
  const reachOf = (x: (typeof s.rows)[number]): CoachReach | undefined => {
    const t = reach.teams.get(x.team);
    if (!t || !open.has(x.team) || !x.login || !confirms(x.role)) return undefined;
    const email = x.email?.trim() || null;
    const sent = email ? reach.emailed.get(`${x.team}|${email.toLowerCase()}`) : undefined;
    const ok = x.coach ? reach.seen.get(`${x.team}|${x.coach}`) : undefined;
    const changedAt = t.changed?.at ?? null;
    const since = t.asks && changedAt && changedAt > t.asks ? changedAt : t.asks;
    return {
      posted: t.posted ? whenLabel(t.posted) : null,
      asks: t.asks && t.posted && t.asks > t.posted ? whenLabel(t.asks) : null,
      up: !!t.asks && t.asks <= now,
      opened: !!since && !!x.last_in && x.last_in >= since,
      confirmedAt: ok ? whenLabel(ok) : null,
      changed: t.changed ? { at: changedAt ? whenLabel(changedAt) : null, what: t.changed.what } : null,
      email,
      emailedAt: sent ? whenLabel(sent) : null,
      emailedBefore: !!sent && !!changedAt && sent < changedAt,
      next: email && t.next ? whenLabel(t.next) : null,
      emailsOn: t.emailsOn,
    };
  };
  const confirmedOf = (x: (typeof s.rows)[number]) => {
    const at = x.coach ? reach.seen.get(`${x.team}|${x.coach}`) : undefined;
    return at ? { at: whenLabel(at), now: done.has(`${x.team}|${x.coach}`) } : null;
  };
  const order = (role: string) => ({ HeadCoach: 1, AsstCoach: 2, AsstCoach2: 2, Manager: 3 })[role] ?? 4;
  const by = new Map<string, WeekStaff[]>();
  for (const x of s.rows.sort((a, b) => order(a.role) - order(b.role) || a.last.localeCompare(b.last) || a.first.localeCompare(b.first)))
    (by.get(x.team) ?? by.set(x.team, []).get(x.team)!).push({
      name: `${x.first} ${x.last}`,
      role: x.role,
      cell: x.cell,
      lastIn: x.last_in ? whenLabel(x.last_in) : null,
      ...(confirms(x.role) ? { confirmed: confirmedOf(x) } : {}),
      reach: reachOf(x),
    });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- doneBy: used above, left out of the result
  return r.rows.map(({ slug, doneBy: _doneBy, ...x }) => ({
    ...x,
    posted: (() => {
      const p = reach.teams.get(x.teamId)?.first;
      return p ? whenLabel(p) : null;
    })(),
    link: loginLink(slug),
    text: confirmText({
      team: x.team,
      confirmed: x.confirmed,
      games: (schedule[x.teamId] ?? []).filter((g) => week.has(`${x.teamId}:${g.id}`)),
      link: loginLink(slug),
    }),
    firstGame: whenLabel(x.firstGame),
    confirmedAt: x.confirmedAt ? whenLabel(x.confirmedAt) : null,
    staff: by.get(x.teamId) ?? [],
  }));
}
