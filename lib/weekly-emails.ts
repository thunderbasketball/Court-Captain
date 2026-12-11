// Weekly emails (SPEC.md section 13; Earl, Dec 6): a League's Directors of Events set up emails that go out on their own
// each week, under the League's gear → Weekly Emails Setup: on or off, the day and time (Eastern); the message is fixed.
// 📅 Confirm your schedule (Wednesday 6 PM, then every 12 hours): the Head and Assistant Coaches of teams with games
// that week (from the day and time set) not started and not confirmed (lib/game-confirm), on why communication matters. ⚠️ Acknowledge a schedule change (just on or off; Thursday
// and Friday at noon and midnight): the coaches of teams whose games changed, or a game was added, after they confirmed.
// 🦓 Rate the officiating, to the Head Coaches whose teams haven't rated the
// officiating of a game they played (lib/official-review.ts unratedRows), all in Bcc, laying out how their ratings help
// develop the League's officials. A scheduled job (netlify/functions/weekly-emails.mjs, every 15 minutes) sends each
// once per week, at or after its time (within 6 hours, so a missed run still goes); nobody to send to: nothing goes.
// 📋 Roster not complete (every day at a time picked): the Head Coaches, Team Managers, whole staff and organization
// staff (Owners, Admins, Directors of Teams) of the League's teams with a published game coming up whose roster isn't
// complete (lib/roster-done: players, birthdates, jersey numbers, none twice), as Home's Remind button copies them.
// 📝 Get Registered (the days picked, at a time picked): the same people for the League's teams (not ALL Season) not
// registered for the next Game Day whose deadline hasn't passed (9 PM Eastern the Sunday before it; the email says so,
// registration itself closes as its options say), with that day and deadline filled in.
// Off the live site, only to whoever set it up (listing who it would have gone to). Who set it, and every send, kept.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { unratedRows } from "./official-review";
import { CONFIRMERS_SQL } from "./coach-checkin";
import { rosterStaff, teamCopies } from "./coach-nudges";
import { rosterTeams } from "./roster-done";
import { INFO } from "./game-confirm-sides";
import { isProgramsDirector } from "./scenic-programs";
import { withTx, type Queryable } from "./sql";
import { easternDate, zonedTime } from "./time";

type Q = Pick<Queryable, "query">;
type Deps = { pool: Pool; now: () => Date };
export type SendDeps = Deps & { sendMail: (m: Mail) => Promise<void>; live: boolean; appUrl: string };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

export const KINDS = ["confirm-schedule", "schedule-change", "roster-incomplete", "get-registered", "rate-officials"] as const;
export type Kind = (typeof KINDS)[number];
export const MESSAGE_MAX = 3000;
const BCC_GROUP = 45; // addresses per email (email services cap recipients per message)
const LATE_HOURS = 6; // a send missed by the job still goes this long after its time
export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// What an email fills in when it goes (Get Registered: the next Game Day and its deadline, written out).
export type Fill = { gameDay: string; deadline: string; short: string };

// Each weekly email: its name, when it goes by default, its subject and its example message.
export const WEEKLY: Record<
  Kind,
  {
    title: string;
    audience: string;
    button: string;
    weekday: number;
    time: string;
    fixed?: { weekday: number; time: string; label: string }[]; // set times (no day and time to pick): just on or off
    daily?: true; // every day at the time picked (no day to pick)
    days?: number[]; // several days picked (these to start), at one time
    repeatHours?: number; // from the day and time picked, again every this many hours through the week
    subject: (league: string, fill?: Fill) => string;
    example: (league: string, fill?: Fill) => string;
  }
> = {
  "confirm-schedule": {
    title: "📅 Confirm your schedule",
    audience: "the Head Coaches, Assistant Coaches and Team Managers of teams with games in the next 7 days they haven't confirmed",
    button: "Confirm your games",
    weekday: 3, // Wednesday
    time: "18:00",
    repeatHours: 12,
    subject: (league) => `${league}: please confirm your games this week`,
    example: (league) =>
      [
        "Coaches,",
        "",
        "Your team has games in the next 7 days that you haven't confirmed yet. It takes less than a minute.",
        "",
        "How to confirm:",
        "1. Open CourtCaptain (the button below) and log in with your cell and PIN.",
        "2. Your games for the week pop up: each game's day, time, opponent, Home or Away, gym and court, with Directions.",
        "3. Check every game: the day, the time and the gym.",
        "4. Tap the big green check at the bottom (I've seen my games). That's it: a green check now shows beside your team.",
        "If the League changes a game later, the pop-up comes back with that game marked Changed: look it over and tap the green check again. Head Coaches, Assistant Coaches and Team Managers can each confirm, and it covers every team you coach.",
        "",
        "Why confirming matters:",
        "• Everyone at the right place: schedules can change (a gym, a time, an opponent). Confirming means you've seen the latest, so your players and families get the right information from you.",
        "• No surprises on Game Day: when both coaches confirm, the League knows the game is on. An unconfirmed game is the first thing we check, and we may reach out to you.",
        "• Others plan around you: host sites staff their gates and scorer tables, and officials are scheduled for every game. A missed game wastes their time and money.",
        "• Problems found early: if a game doesn't work for your team, tell the League now, not on Game Day, so we can fix it for everyone.",
        "• Your opponent knows you're coming: a green check beside your team shows the other coach you've confirmed.",
        "",
        "This reminder comes every 12 hours until you confirm or your game starts.",
        "",
        "Good communication is what makes Game Day run smoothly for every team. Thank you!",
        "",
        `${league}`,
      ].join("\n"),
  },
  "schedule-change": {
    title: "⚠️ Acknowledge a schedule change",
    audience: "the Head Coaches, Assistant Coaches and Team Managers of teams whose games changed (or a game was added) after they confirmed",
    button: "Confirm the change",
    weekday: 4,
    time: "12:00",
    // Thursday and Friday at noon and at midnight (the end of each day).
    fixed: [
      { weekday: 4, time: "12:00", label: "Thursday noon" },
      { weekday: 5, time: "00:00", label: "Thursday midnight" },
      { weekday: 5, time: "12:00", label: "Friday noon" },
      { weekday: 6, time: "00:00", label: "Friday midnight" },
    ],
    subject: (league) => `${league}: a game changed, please confirm you've seen it`,
    example: (league) =>
      [
        "Coaches,",
        "",
        "A game on your team's schedule changed after you confirmed it (a new day, time, gym, court, opponent, or Home and Away), or a new game was added. Please confirm you've seen the change so everyone shows up at the right place.",
        "",
        "How to confirm the change:",
        "1. Open CourtCaptain (the button below) and log in with your cell and PIN.",
        "2. A Schedule change pop-up shows your games for the week, with the changed game outlined in amber and marked Changed (or New).",
        "3. Check that game: the day, the time and the gym.",
        "4. Tap the big green check (I've got the change).",
        "",
        "Please pass the change on to your players and families right away. If the new time or place doesn't work for your team, tell the League today so we can fix it before Game Day.",
        "",
        "This reminder goes out at noon and midnight on Thursday and Friday until the change is confirmed. Thank you!",
        "",
        `${league}`,
      ].join("\n"),
  },
  "roster-incomplete": {
    title: "📋 Roster not complete",
    audience: "the coaches and organization staff of teams with a game scheduled whose roster isn't complete",
    button: "Finish your roster",
    weekday: 0,
    time: "18:00",
    daily: true,
    subject: (league) => `${league}: finish your team's roster before your next game`,
    example: (league) =>
      [
        "Coaches,",
        "",
        "Your team has a game coming up, and its roster isn't complete yet. A complete roster has:",
        "• Every player on the team",
        "• Each player's birthdate",
        "• Each player's jersey number, with no number used twice",
        "",
        "Why it matters:",
        "• Players who aren't on the roster can't play, and rosters lock after your team's first game.",
        "• Each birthdate shows the player is eligible for the grade (the Age Control Date is Sept 1). A player who can't be verified can be protested and sat down.",
        "• Jersey numbers go on the scoresheet, so every basket and foul goes to the right player.",
        "",
        "How to finish it:",
        "1. Open CourtCaptain (the button below) and log in with your cell and PIN.",
        "2. Open your team, then Roster.",
        "3. Add any missing players, birthdates and jersey numbers. It takes about 5 minutes.",
        "",
        "Your organization's staff are copied so they can help. This reminder goes out every day until the roster is complete.",
        "",
        `${league}`,
      ].join("\n"),
  },
  "get-registered": {
    title: "📝 Get Registered",
    audience: "the coaches and organization staff of teams not registered for the next Game Day",
    button: "Register now",
    weekday: 4,
    time: "12:00",
    days: [4, 0], // Thursday and Sunday
    subject: (league, f) => (f ? `${league}: register for ${f.short} by ${f.deadline}` : `${league}: register for the next Game Day`),
    example: (league, f) => {
      const day = f?.gameDay ?? "[the next Game Day]";
      const by = f?.deadline ?? "[9:00 PM the Sunday before it]";
      return [
        "Coaches,",
        "",
        `Your team isn't registered yet for the next Game Day, ${day}. To play that day, register by ${by} (Eastern), so the League can build the schedule.`,
        "",
        "How to register:",
        "1. Open CourtCaptain (the button below) and log in with your cell and PIN.",
        "2. Open your team and tap Add dates (or Register).",
        `3. Pick ${f?.short ?? "the date"} under 1 Game – Single Day or 2 Games – Single Day, then confirm.`,
        "",
        "Not playing that day? Nothing to do. This reminder goes out until your team registers for that day or the deadline passes.",
        "",
        `${league}`,
      ].join("\n");
    },
  },
  "rate-officials": {
    title: "🦓 Rate the officiating",
    audience: "the Head Coaches whose teams haven't rated a game they played",
    button: "Rate your games now",
    weekday: 0, // Sunday
    time: "18:00",
    subject: (league) => `${league}: please rate the officiating from your games`,
    example: (league) =>
      [
        "Coaches,",
        "",
        "Your team has games this season whose officiating you haven't rated yet. It takes about 30 seconds: open CourtCaptain and a pop-up asks about each game you played, from 1 (worst) to 5 (best).",
        "",
        "How your ratings help us develop our officials:",
        "• Coaching each official: every official gets a fair score from all of your games, so we know who's ready for bigger games and who needs a mentor.",
        "• Better crews: we see which pairs of officials work well together, and pair newer officials with experienced ones.",
        "• Where it slips: we find the gyms, times of day, grades, levels and close games where officiating falls off, and train for exactly those.",
        "• Fair to officials: we account for tough and easy graders and compare both benches, so one heated game doesn't sink an official.",
        "• Fair to you: your rating is anonymous. No official, coach or club ever sees who rated what.",
        "",
        "The more games rated, the better the officiating gets for every team. Thank you for your help.",
        "",
        `${league}`,
      ].join("\n"),
  },
};

const isKind = (v: unknown): v is Kind => typeof v === "string" && (KINDS as readonly string[]).includes(v);
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// Pure: this week's time for a weekday and time (Eastern): the latest one at or before now.
export function lastSlot(weekday: number, time: string, now: Date): Date {
  const today = easternDate(now);
  const wd = new Date(`${today}T12:00:00Z`).getUTCDay();
  const day = plus(today, -((wd - weekday + 7) % 7));
  const [h, mi] = time.split(":").map(Number);
  const [y, mo, d] = day.split("-").map(Number);
  const at = zonedTime(y, mo, d, h, mi);
  if (at.getTime() <= now.getTime()) return at;
  const [y2, mo2, d2] = plus(day, -7).split("-").map(Number);
  return zonedTime(y2, mo2, d2, h, mi);
}
export const nextSlot = (weekday: number, time: string, now: Date) => {
  const last = lastSlot(weekday, time, now);
  const [y, mo, d] = plus(easternDate(last), 7).split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  return zonedTime(y, mo, d, h, mi);
};

// An email's times each week: its set times, every day, the days picked, or the day picked; at the time picked.
export const slotsOf = (kind: Kind, weekday: number, time: string, weekdays: number[] | null = null) => {
  const w = WEEKLY[kind];
  if (w.fixed) return w.fixed;
  if (w.repeatHours) {
    // The day and time picked, then every repeatHours through the week (12: twice a day, 14 times).
    const [h, mi] = time.split(":").map(Number);
    return Array.from({ length: Math.floor((7 * 24) / w.repeatHours) }, (_, k) => {
      const at = h + k * w.repeatHours!;
      return { weekday: (weekday + Math.floor(at / 24)) % 7, time: `${String(at % 24).padStart(2, "0")}:${String(mi).padStart(2, "0")}` };
    });
  }
  const days = w.daily ? [0, 1, 2, 3, 4, 5, 6] : w.days ? (weekdays?.length ? weekdays : w.days) : [weekday];
  return days.map((d) => ({ weekday: d, time }));
};

// Get Registered's Game Day: the League's next Game Day whose deadline (9 PM Eastern the Sunday before it; a week
// before when it's a Sunday) hasn't passed. Null: none left.
export const REG_DEADLINE = "21:00";
export async function nextRegDay(q: Q, programId: string, now: Date): Promise<{ id: string; day: string; deadline: Date } | null> {
  const days = (
    await q.query<{ id: string; day: string }>(
      `select g.id::text, to_char(g.day, 'YYYY-MM-DD') as day from program_game_days pg join game_days g on g.id = pg.game_day_id
        where pg.program_id = $1 and pg.kind = 'game' and g.day >= $2::date order by g.day`,
      [programId, easternDate(now)],
    )
  ).rows;
  for (const d of days) {
    const deadline = regDeadline(d.day);
    if (deadline.getTime() > now.getTime()) return { ...d, deadline };
  }
  return null;
}
// Pure: 9 PM Eastern the Sunday before a Game Day (YYYY-MM-DD).
export function regDeadline(day: string): Date {
  const wd = new Date(`${day}T12:00:00Z`).getUTCDay();
  const [y, mo, d] = plus(day, -(wd || 7)).split("-").map(Number);
  const [h, mi] = REG_DEADLINE.split(":").map(Number);
  return zonedTime(y, mo, d, h, mi);
}
const fillFor = (t: { day: string; deadline: Date } | null): Fill | undefined => {
  if (!t) return undefined;
  const fmt = (o: Intl.DateTimeFormatOptions, d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", ...o });
  const day = new Date(`${t.day}T12:00:00Z`);
  return {
    gameDay: fmt({ weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }, day),
    short: fmt({ weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }, day),
    deadline: `${fmt({ hour: "numeric", minute: "2-digit" }, t.deadline)} ${fmt({ weekday: "long", month: "long", day: "numeric" }, t.deadline)}`,
  };
};
// This week's latest time that has come, of an email's times.
export function lastOf(slots: { weekday: number; time: string }[], now: Date): Date {
  return new Date(Math.max(...slots.map((x) => lastSlot(x.weekday, x.time, now).getTime())));
}

// The email itself: the message, then the link to rate.
export function emailText(message: string, link: string, button = "Rate your games now"): string {
  return `${message.trim()}\n\n${button}: ${link}\n`;
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const emailHtml = (message: string, link: string, button: string) =>
  `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5">${esc(message.trim()).replace(/\n/g, "<br>")}` +
  `<p><a href="${esc(link)}" style="display:inline-block;background:#1d2bd8;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600">${esc(button)}</a></p></div>`;

type Row = {
  program_id: string;
  league: string;
  org: string;
  kind: Kind;
  enabled: boolean;
  weekday: number;
  weekdays: number[] | null;
  time: string;
  message: string | null;
  set_by: string;
  set_by_email: string | null;
};
const ROWS = `select e.program_id::text, p.name as league, p.org, e.kind, e.enabled, e.weekday, e.weekdays, to_char(e.send_at, 'HH24:MI') as time, e.message, e.set_by,
                     (select u.email from users u where u.coach_id = e.set_by_id) as set_by_email
                from program_weekly_emails e join scenic_programs p on p.id = e.program_id`;

// One person an email went to, for the Sent log: their name (from their login), their teams here, their email.
export type SentTo = { name: string; teams: string[]; email: string };
type Who = { emails: string[]; teams: number; noEmail: number; rows: { team: string; emails: string[] }[] }; // rows: for the Sent log (peopleOf), only when it sends

// Pure: the next time a team still not confirmed is emailed to confirm its games, by the League's emails that are on
// (Confirm your schedule; a schedule change, once its coaches had confirmed a game): the first time that comes with one
// of its games still to play in that email's week. Null: none before its games.
export function nextConfirmEmail(
  on: readonly { kind: Kind; weekday: number; time: string }[],
  games: readonly { day: string; at: Date }[],
  confirmedBefore: boolean,
  now: Date,
): Date | null {
  const times: number[] = [];
  for (const e of on) {
    const changed = e.kind === "schedule-change";
    if (e.kind !== "confirm-schedule" && !(changed && confirmedBefore)) continue;
    for (const s of slotsOf(e.kind, e.weekday, e.time)) {
      const at = nextSlot(s.weekday, s.time, now);
      const from = easternDate(changed ? at : lastSlot(e.weekday, e.time, at));
      if (games.some((g) => g.at > at && g.day >= from && g.day <= plus(from, 6))) times.push(at.getTime());
    }
  }
  return times.length ? new Date(Math.min(...times)) : null;
}

// The people behind a list of teams' emails, sorted by name: each email once, with its teams.
async function peopleOf(q: Q, rows: { team: string; emails: string[] }[]): Promise<SentTo[]> {
  const teams = new Map<string, string[]>();
  for (const r of rows) for (const e of r.emails) teams.set(e, [...(teams.get(e) ?? []), r.team]);
  if (!teams.size) return [];
  const names = new Map(
    (
      await q.query<{ email: string; name: string }>(
        `select v.e as email, string_agg(distinct u.first_name || ' ' || u.last_name, ', ') as name
           from users u cross join lateral (values (lower(u.email)), (lower(u.verified_email))) v (e)
          where u.active and v.e = any($1::text[]) group by v.e`,
        [[...teams.keys()]],
      )
    ).rows.map((x) => [x.email, x.name]),
  );
  return [...teams]
    .map(([email, t]) => ({ name: names.get(email) ?? "", teams: [...new Set(t)].sort((a, b) => a.localeCompare(b)), email }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.email.localeCompare(b.email));
}
const whoOf = (rows: { team: string; emails: string[] }[]): Who => ({
  emails: [...new Set(rows.flatMap((r) => r.emails))].sort(),
  teams: rows.length,
  noEmail: rows.filter((r) => !r.emails.length).length,
  rows,
});

// Who it goes to now: the coaches' emails (sorted), how many teams, and (for the Sent log) who they are.
async function recipients(q: Q, kind: Kind, programId: string, now: Date): Promise<Who> {
  if (kind === "rate-officials") return whoOf(await unratedRows(q, now, programId));
  if (kind === "roster-incomplete") return rosterWho(q, programId, now);
  if (kind === "get-registered") return registerWho(q, programId, now);
  // Confirm your schedule: teams with a published game in the next 7 days (today on) that none of its Head or Assistant
  // Coaches has confirmed as it is now (lib/game-confirm), and those coaches' emails. A schedule change: only teams whose
  // coaches had confirmed one of those games before (any version), so a change or a new game came after.
  const changed = kind === "schedule-change";
  // Confirm your schedule: the week from its day and time set (the latest start); a change: from today. Only games not
  // started yet (a game's start passed: it's no longer asked about).
  let from = easternDate(now);
  if (!changed) {
    const set = (
      await q.query<{ weekday: number; time: string }>(
        "select weekday, to_char(send_at, 'HH24:MI') as time from program_weekly_emails where program_id = $1 and kind = 'confirm-schedule'",
        [programId],
      )
    ).rows[0];
    const w = WEEKLY["confirm-schedule"];
    from = easternDate(lastSlot(set?.weekday ?? w.weekday, set?.time ?? w.time, now));
  }
  const r = await q.query<{ team: string; emails: string[] }>(
    `with k as (${CONFIRMERS_SQL}),
          w as (
            select x.me as team, m.id as matchup, ${INFO} as info
              from scenic_matchups m
              cross join lateral (values (m.team_a, m.team_b, 'a'), (m.team_b, m.team_a, 'b')) x (me, other, side)
             where m.program_id = $1 and x.me is not null and m.day between $2::date and $2::date + 6
               and (m.starts is null or (m.day + m.starts) at time zone 'America/New_York' > $4)
               and scenic_game_published(m.program_id, m.day, m.team_a)
               and not exists (select 1 from scenic_team_off o where o.program_id = m.program_id and o.team_id = x.me and o.off in (m.day::text, 'program'))),
          open as (
            select distinct w.team from w
             where not exists (select 1 from k join coach_game_seen g on g.coach_id = k.coach and g.matchup_id = w.matchup and g.info = w.info where k.team = w.team)
               and (not $3 or exists (select 1 from w w2 join k on k.team = w2.team join coach_game_seen g on g.coach_id = k.coach and g.matchup_id = w2.matchup
                                       where w2.team = w.team)))
     select st.name as team, coalesce((select array_agg(distinct lower(u.email)) from k join users u on u.coach_id = k.coach
                       where k.team = st.id and u.active and u.email is not null and u.email <> ''), '{}') as emails
       from open join scenic_teams st on st.id = open.team
      where st.name not like '%(DEV)'`,
    [programId, from, changed, now],
  );
  return whoOf(r.rows);
}

// Roster not complete: the League's teams with a published game from today on (not a day they're out) whose roster
// isn't complete; each team's Head Coach and Team Manager, its whole staff and its organization's staff.
async function rosterWho(q: Q, programId: string, now: Date): Promise<Who> {
  // The rosters and the teams with a game coming up, side by side; then the staff and the copies, side by side.
  const [all, playing] = await Promise.all([
    rosterTeams(q, "scenic-city", now),
    q.query<{ id: string }>(
      `select distinct x.me::text as id from scenic_matchups m cross join lateral (values (m.team_a), (m.team_b)) x (me)
        where m.program_id = $1 and m.day >= $2::date and x.me is not null and scenic_game_published(m.program_id, m.day, m.team_a)
          and not exists (select 1 from scenic_team_off o where o.program_id = m.program_id and o.team_id = x.me and o.off in (m.day::text, 'program'))`,
      [programId, easternDate(now)],
    ),
  ]);
  const plays = new Set(playing.rows.map((x) => x.id));
  const open = all.filter((t) => t.missing.length && plays.has(t.id));
  return staffWho(q, open);
}

// Get Registered: the League's teams (not ALL Season, not out for the season or that day, not DEV) with no pick on the
// next Game Day whose deadline hasn't passed; the same people as Roster not complete.
async function registerWho(q: Q, programId: string, now: Date): Promise<Who> {
  const target = await nextRegDay(q, programId, now);
  if (!target) return whoOf([]);
  const teams = (
    await q.query<{ id: string; name: string }>(
      `select t.id::text, t.name from scenic_registrations r join scenic_teams t on t.id = r.team_id
        where r.program_id = $1 and r.removed_by is null and not r.all_season and t.name not like '%(DEV)'
          and not exists (select 1 from scenic_registration_days d where d.program_id = r.program_id and d.team_id = r.team_id and d.game_day_id = $2)
          and not exists (select 1 from scenic_team_off o where o.program_id = r.program_id and o.team_id = r.team_id and o.off in ($3, 'program'))`,
      [programId, target.id, target.day],
    )
  ).rows;
  return staffWho(q, teams);
}

// The people for a list of League teams: each team's Head Coach and Team Manager, and (only when one of them has an
// email) its whole staff and its organization's Owners, Admins and Directors of Teams, as Home's Remind button copies.
async function staffWho(q: Q, open: { id: string; name: string }[]): Promise<Who> {
  if (!open.length) return whoOf([]);
  const ids = open.map((t) => t.id);
  const [{ staff, mail }, copies] = await Promise.all([
    rosterStaff(q, "scenic-city", ids).then(async (staff) => ({
      staff,
      mail: new Map(
        (
          await q.query<{ id: string; email: string | null }>(
            "select coach_id as id, coalesce(verified_email, email) as email from users where coach_id = any($1::text[]) and active",
            [staff.map((x) => x.coach_id)],
          )
        ).rows.flatMap((u) => (u.email?.includes("@") ? [[u.id, u.email.trim().toLowerCase()] as const] : [])),
      ),
    })),
    teamCopies(q, "scenic-city", ids),
  ]);
  const name = new Map(open.map((t) => [t.id, t.name]));
  const rows = ids
    .map((id) => {
      const coaches = staff.filter((x) => x.team === id).flatMap((x) => (mail.has(x.coach_id) ? [mail.get(x.coach_id)!] : []));
      // Nobody to answer for it: no Head Coach or Team Manager email (copies alone don't count as reaching the team).
      return { team: name.get(id)!, emails: coaches.length ? [...new Set([...coaches, ...(copies.get(id) ?? []).map((e) => e.toLowerCase())])] : [] };
    })
    .sort((a, b) => a.team.localeCompare(b.team));
  return whoOf(rows);
}

const leagueOf = async (q: Q, programId: string) =>
  (await q.query<{ name: string; org: string }>("select name, org from scenic_programs where id = $1 and kind = 'League'", [programId])).rows[0] ?? null;

export type WeeklyEmail = {
  kind: Kind;
  title: string;
  audience: string; // who it goes to
  button: string; // the button under the message
  when: string | null; // set times ("Thursday noon, …"): no day and time to pick
  daily: boolean; // every day: only the time to pick
  pickDays: boolean; // several days to pick (weekdays), at one time
  repeatHours: number | null; // then again every this many hours
  weekdays: number[]; // the days it goes (pickDays)
  enabled: boolean;
  weekday: number;
  time: string; // "HH:MM" Eastern
  message: string; // what's saved, or the example
  example: string;
  subject: string;
  setBy: string | null;
  next: string | null; // ISO, while on
  now: { emails: number; teams: number; noEmail: number }; // who it would go to now
  last: { at: string; recipients: number; by: string; test: boolean } | null; // the latest send of any kind (tests too)
  lastSent: { at: string; recipients: number; error: string | null } | null; // the last time it really went out (not a test; someone to send to)
};

// The League's weekly emails, for its gear (Directors of Events). Null: not theirs to see.
export async function weeklyEmails(deps: Deps, viewer: SessionUser, programId: unknown): Promise<Result<{ emails: WeeklyEmail[] }>> {
  if (!isId(programId)) return { ok: false, message: "That League no longer exists." };
  const now = deps.now();
  // Everything at once (who they are is checked before anything is returned): the League, its settings, each email's
  // last send (one query), and who each would go to now (the slow part).
  const [director, league, saved, lasts, sents, whos, reg] = await Promise.all([
    isProgramsDirector(deps.pool, viewer),
    leagueOf(deps.pool, programId),
    deps.pool.query<Row>(`${ROWS} where e.program_id = $1`, [programId]).then((r) => r.rows),
    deps.pool.query<{ kind: Kind; at: Date; recipients: number; by: string; test: boolean }>(
      `select distinct on (kind) kind, sent_at as at, recipients, sent_by as by, test from program_weekly_email_sends
        where program_id = $1 order by kind, sent_at desc, id desc`,
      [programId],
    ),
    deps.pool.query<{ kind: Kind; at: Date; recipients: number; error: string | null }>(
      `select distinct on (kind) kind, sent_at as at, recipients, error from program_weekly_email_sends
        where program_id = $1 and not test and recipients > 0 order by kind, sent_at desc, id desc`,
      [programId],
    ),
    Promise.all(KINDS.map((kind) => recipients(deps.pool, kind, programId, now))),
    nextRegDay(deps.pool, programId, now),
  ]);
  if (!director) return { ok: false, message: "Only a Scenic City Director of Events can do that." };
  if (!league) return { ok: false, message: "That League no longer exists." };
  const emails: WeeklyEmail[] = [];
  for (const [i, kind] of KINDS.entries()) {
    const w = WEEKLY[kind];
    const row = saved.find((r) => r.kind === kind);
    const weekday = row?.weekday ?? w.weekday;
    const time = row?.time ?? w.time;
    const who = whos[i];
    const fill = fillFor(reg);
    const weekdays = slotsOf(kind, weekday, time, row?.weekdays ?? null).map((x) => x.weekday);
    const last = lasts.rows.find((x) => x.kind === kind);
    const sent = sents.rows.find((x) => x.kind === kind);
    emails.push({
      kind,
      title: w.title,
      audience: w.audience,
      button: w.button,
      when: w.fixed ? w.fixed.map((f) => f.label).join(", ") : null,
      daily: !!w.daily,
      pickDays: !!w.days,
      repeatHours: w.repeatHours ?? null,
      weekdays: w.days ? [...new Set(weekdays)].sort() : [],
      enabled: row?.enabled ?? false,
      weekday,
      time,
      message: row?.message ?? w.example(league.name, fill),
      example: w.example(league.name, fill),
      subject: w.subject(league.name, fill),
      setBy: row?.set_by ?? null,
      next: row?.enabled ? new Date(Math.min(...slotsOf(kind, weekday, time, row.weekdays).map((x) => nextSlot(x.weekday, x.time, now).getTime()))).toISOString() : null,
      now: { emails: who.emails.length, teams: who.teams, noEmail: who.noEmail },
      last: last ? { at: last.at.toISOString(), recipients: last.recipients, by: last.by, test: last.test } : null,
      lastSent: sent ? { at: sent.at.toISOString(), recipients: sent.recipients, error: sent.error } : null,
    });
  }
  return { ok: true, emails };
}

// Save one: on or off, the day and time (Eastern, on the quarter hour) and the message (blank: the example).
export async function saveWeeklyEmail(
  deps: Deps,
  viewer: SessionUser,
  programId: unknown,
  kind: unknown,
  input: { enabled?: unknown; weekday?: unknown; weekdays?: unknown; time?: unknown; message?: unknown },
): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(programId) || !isKind(kind)) return { ok: false, message: "That email wasn't found." };
  const fixed = WEEKLY[kind].fixed?.[0]; // set times: only on or off
  const { enabled } = input;
  // Several days (Get Registered): at least one, each 0-6; the first is kept as its day too.
  let weekdays: number[] | null = null;
  if (WEEKLY[kind].days) {
    const raw = input.weekdays;
    if (!Array.isArray(raw) || !raw.length || raw.length > 7 || raw.some((d) => !Number.isInteger(d) || d < 0 || d > 6))
      return { ok: false, message: "Pick at least one day it goes out." };
    weekdays = [...new Set(raw as number[])].sort();
  }
  const weekday = fixed ? fixed.weekday : weekdays ? weekdays[0] : input.weekday;
  const time = fixed ? fixed.time : input.time;
  if (typeof enabled !== "boolean") return { ok: false, message: "Turn it on or off." };
  if (!Number.isInteger(weekday) || (weekday as number) < 0 || (weekday as number) > 6) return { ok: false, message: "Pick the day it goes out." };
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):(00|15|30|45)$/.test(time)) return { ok: false, message: "Pick the time it goes out (on the quarter hour)." };
  const raw = typeof input.message === "string" ? input.message.replace(/\r\n/g, "\n").trim() : "";
  if (raw.length > MESSAGE_MAX) return { ok: false, message: `The message can be up to ${MESSAGE_MAX} characters.` };
  if (!(await isProgramsDirector(deps.pool, viewer))) return { ok: false, message: "Only a Scenic City Director of Events can do that." };
  return withTx(deps.pool, async (q) => {
    const league = (await q.query<{ name: string }>("select name from scenic_programs where id = $1 and kind = 'League' for update", [programId])).rows[0];
    if (!league) return { ok: false as const, message: "That League no longer exists." };
    const message = !raw || raw === WEEKLY[kind].example(league.name) ? null : raw; // the example stays the example
    await q.query(
      `insert into program_weekly_emails (program_id, kind, enabled, weekday, weekdays, send_at, message, set_by, set_by_id, set_at)
       values ($1, $2, $3, $4, $5, $6::time, $7, $8, $9, $10)
       on conflict (program_id, kind) do update set enabled = excluded.enabled, weekday = excluded.weekday, weekdays = excluded.weekdays,
         send_at = excluded.send_at, message = excluded.message, set_by = excluded.set_by, set_by_id = excluded.set_by_id, set_at = excluded.set_at`,
      [programId, kind, enabled, weekday, weekdays, time, message, `${viewer.firstName} ${viewer.lastName}`, viewer.coachId, deps.now()],
    );
    return { ok: true as const };
  });
}

// Send one to its recipients in Bcc, in groups (To: whoever set it up, else the app's own address). Off the live site:
// only To, with who it would have gone to.
async function deliver(deps: SendDeps, to: string, kind: Kind, subject: string, message: string, link: string, bcc: string[]): Promise<void> {
  const text = emailText(message, link, WEEKLY[kind].button);
  const html = emailHtml(message, link, WEEKLY[kind].button);
  if (!deps.live) {
    const note = `\n\n---\nTEST (not the live site): sent only to you. On the live site it goes in Bcc to ${bcc.length}:\n${bcc.join("\n") || "(nobody right now)"}`;
    await deps.sendMail({ to, subject: `[TEST] ${subject}`, text: text + note, html: html + `<pre>${esc(note)}</pre>` });
    return;
  }
  for (let i = 0; i < bcc.length; i += BCC_GROUP) await deps.sendMail({ to, bcc: bcc.slice(i, i + BCC_GROUP), subject, text, html });
}
const linkFor = (appUrl: string, org: string) => `${appUrl.replace(/\/+$/, "")}/login/${org}`;
const fallbackTo = () => process.env.GMAIL_USER || process.env.EMAIL_FROM || "";

// Send test to me: the email as it is now, only to them (it lists who it would go to). Kept as a test send.
export async function sendWeeklyTest(deps: SendDeps, viewer: SessionUser, programId: unknown, kind: unknown): Promise<Result<{ would: number }>> {
  if (viewer.actingBy) return { ok: false, message: "Viewing as someone else: view only." };
  if (!isId(programId) || !isKind(kind)) return { ok: false, message: "That email wasn't found." };
  if (!(await isProgramsDirector(deps.pool, viewer))) return { ok: false, message: "Only a Scenic City Director of Events can do that." };
  const me = (await deps.pool.query<{ email: string | null }>("select email from users where coach_id = $1", [viewer.coachId])).rows[0]?.email;
  if (!me) return { ok: false, message: "Add your email (My dashboard) to get a test." };
  const league = await leagueOf(deps.pool, programId);
  if (!league) return { ok: false, message: "That League no longer exists." };
  const row = (await deps.pool.query<Row>(`${ROWS} where e.program_id = $1 and e.kind = $2`, [programId, kind])).rows[0];
  const who = await recipients(deps.pool, kind, programId, deps.now());
  const fill = kind === "get-registered" ? fillFor(await nextRegDay(deps.pool, programId, deps.now())) : undefined;
  await deliver(
    { ...deps, live: false },
    me,
    kind,
    WEEKLY[kind].subject(league.name, fill),
    row?.message ?? WEEKLY[kind].example(league.name, fill),
    linkFor(deps.appUrl, league.org),
    who.emails,
  );
  const name = `${viewer.firstName} ${viewer.lastName}`;
  await deps.pool.query(
    "insert into program_weekly_email_sends (program_id, kind, slot, test, recipients, sent_by, sent_at, sent_to) values ($1, $2, $3, true, $4, $5, $3, $6)",
    [programId, kind, deps.now(), who.emails.length, `${name} (test)`, JSON.stringify([{ name, teams: [], email: me.toLowerCase() }])],
  );
  return { ok: true, would: who.emails.length };
}

// The scheduled job: every weekly email that's on and due (its time this week has come, within 6 hours, not sent yet).
export async function runWeeklyEmails(deps: SendDeps): Promise<{ sent: { program: string; kind: Kind; recipients: number }[] }> {
  const now = deps.now();
  const rows = (await deps.pool.query<Row>(`${ROWS} where e.enabled and p.ends_on >= $1::date`, [easternDate(now)])).rows;
  const sent: { program: string; kind: Kind; recipients: number }[] = [];
  for (const r of rows) {
    const slot = lastOf(slotsOf(r.kind, r.weekday, r.time, r.weekdays), now);
    if (now.getTime() - slot.getTime() > LATE_HOURS * 3_600_000) continue;
    const who = await recipients(deps.pool, r.kind, r.program_id, now);
    // Claim this week's send first: only one run sends it.
    const claimed = await deps.pool.query(
      `insert into program_weekly_email_sends (program_id, kind, slot, recipients, sent_by, sent_at, sent_to) values ($1, $2, $3, $4, 'Scheduled', $5, $6)
       on conflict (program_id, kind, slot) where not test do nothing returning id`,
      [r.program_id, r.kind, slot, who.emails.length, now, JSON.stringify(who.emails.length ? await peopleOf(deps.pool, who.rows) : [])],
    );
    if (!claimed.rowCount || !who.emails.length) continue;
    const id = (claimed.rows[0] as { id: string }).id;
    const to = r.set_by_email || fallbackTo();
    const failed = (why: string) => deps.pool.query("update program_weekly_email_sends set error = $2 where id = $1", [id, why.slice(0, 300)]);
    if (!to) {
      await failed("No address to send it from (whoever set it up has no email).");
      continue;
    }
    try {
      const fill = r.kind === "get-registered" ? fillFor(await nextRegDay(deps.pool, r.program_id, now)) : undefined;
      await deliver(deps, to, r.kind, WEEKLY[r.kind].subject(r.league, fill), r.message ?? WEEKLY[r.kind].example(r.league, fill), linkFor(deps.appUrl, r.org), who.emails);
    } catch (e) {
      await failed(`The email service refused it: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    sent.push({ program: r.program_id, kind: r.kind, recipients: who.emails.length });
  }
  return { sent };
}

export type LogEntry = {
  at: string; // ISO, when it was sent
  scheduled: boolean; // false: a test
  by: string; // "Scheduled" or who sent the test
  recipients: number; // a test: how many it would have gone to
  sentTo: SentTo[] | null; // null: sent before the log kept names
  error: string | null;
  // Took action since (Earl, Dec 6): of the teams it went out about, those that did what it asked after it was sent.
  acted: { teams: number; done: string[] } | null; // null: a test, or names not recorded
};
export const LOG_MAX = 50;

// An email's Sent log (Directors of Events): its sends, newest first (the latest 50), each with who it went to. Sends
// that found nobody to send to aren't listed (nothing went out).
export async function weeklyEmailLog(deps: Deps, viewer: SessionUser, programId: unknown, kind: unknown): Promise<Result<{ log: LogEntry[] }>> {
  if (!isId(programId) || !isKind(kind)) return { ok: false, message: "That email wasn't found." };
  if (!(await isProgramsDirector(deps.pool, viewer))) return { ok: false, message: "Only a Scenic City Director of Events can do that." };
  const r = await deps.pool.query<{ at: Date; test: boolean; by: string; recipients: number; sent_to: SentTo[] | null; error: string | null }>(
    `select sent_at as at, test, sent_by as by, recipients, sent_to, error from program_weekly_email_sends
      where program_id = $1 and kind = $2 and (test or recipients > 0) order by sent_at desc, id desc limit ${LOG_MAX}`,
    [programId, kind],
  );
  const sends = r.rows.filter((x) => !x.test && x.sent_to && !x.error);
  const done = await actedSince(deps.pool, kind, programId, sends.map((x) => ({ at: x.at, teams: [...new Set(x.sent_to!.flatMap((p) => p.teams))] })), deps.now());
  return {
    ok: true,
    log: r.rows.map((x) => {
      const teams = x.sent_to ? [...new Set(x.sent_to.flatMap((p) => p.teams))] : [];
      return {
        at: x.at.toISOString(),
        scheduled: !x.test,
        by: x.by,
        recipients: x.recipients,
        sentTo: x.sent_to,
        error: x.error,
        acted: !x.test && x.sent_to && !x.error ? { teams: teams.length, done: teams.filter((t) => done.has(`${x.at.toISOString()}|${t}`)).sort((a, b) => a.localeCompare(b)) } : null,
      };
    }),
  };
}

// Which teams did what an email asked after it went out (keys "<sent ISO>|<team>"). Teams are matched by name among the
// League's teams. Confirm your schedule and a schedule change: one of its Head or Assistant Coaches confirmed one of its
// League games after the send. Rate the officiating: one of them rated one of its games after. Get Registered: the team
// registered a Game Day after. Roster not complete: its roster is complete now (no time on a roster being done).
async function actedSince(q: Q, kind: Kind, programId: string, sends: { at: Date; teams: string[] }[], now: Date): Promise<Set<string>> {
  const pairs = sends.flatMap((x) => x.teams.map((team) => ({ at: x.at, team })));
  const out = new Set<string>();
  if (!pairs.length) return out;
  if (kind === "roster-incomplete") {
    const open = new Set((await rosterTeams(q, "scenic-city", now)).filter((t) => t.missing.length).map((t) => t.name));
    for (const p of pairs) if (!open.has(p.team)) out.add(`${p.at.toISOString()}|${p.team}`);
    return out;
  }
  const did =
    kind === "get-registered"
      ? `exists (select 1 from scenic_registration_days d where d.program_id = $1 and d.team_id = t.id and d.registered_at > p.at)`
      : kind === "rate-officials"
        ? `exists (select 1 from official_ratings x join scenic_matchups m on m.id = x.matchup_id and m.program_id = $1 and t.id in (m.team_a, m.team_b)
                     join k on k.team = t.id and k.coach = x.coach_id where x.rated_at > p.at)`
        : `exists (select 1 from coach_game_seen x join scenic_matchups m on m.id = x.matchup_id and m.program_id = $1 and t.id in (m.team_a, m.team_b)
                     join k on k.team = t.id and k.coach = x.coach_id where x.seen_at > p.at)`;
  const r = await q.query<{ at: Date; team: string }>(
    `with k as (${CONFIRMERS_SQL}),
          p as (select * from unnest($2::timestamptz[], $3::text[]) as p (at, team))
     select distinct p.at, p.team from p
       join scenic_teams t on t.name = p.team
       join scenic_registrations rg on rg.team_id = t.id and rg.program_id = $1
      where ${did}`,
    [programId, pairs.map((p) => p.at), pairs.map((p) => p.team)],
  );
  for (const x of r.rows) out.add(`${x.at.toISOString()}|${x.team}`);
  return out;
}

// The impact pop-up (Earl, Dec 6): for the League's Directors of Events, each weekly email's latest send that went out
// (the past 7 days, a League still running) that at least one team has acted on since: how many of its teams, and which.
export type EmailImpact = { id: string; program: string; kind: Kind; title: string; at: string; coaches: number; teams: number; done: string[] };
export async function emailImpact(deps: Deps, viewer: SessionUser): Promise<EmailImpact[]> {
  if (viewer.actingBy || !(await isProgramsDirector(deps.pool, viewer))) return [];
  const now = deps.now();
  const r = await deps.pool.query<{ id: string; program_id: string; program: string; kind: Kind; at: Date; recipients: number; sent_to: SentTo[] }>(
    `select distinct on (s.program_id, s.kind) s.id::text, s.program_id::text, p.name as program, s.kind, s.sent_at as at, s.recipients, s.sent_to
       from program_weekly_email_sends s join scenic_programs p on p.id = s.program_id and p.kind = 'League' and p.ends_on >= $2::date
      where not s.test and s.recipients > 0 and s.error is null and s.sent_to is not null and s.sent_at > $1::timestamptz - interval '7 days'
      order by s.program_id, s.kind, s.sent_at desc, s.id desc`,
    [now, easternDate(now)],
  );
  const out: EmailImpact[] = [];
  for (const x of r.rows) {
    const teams = [...new Set(x.sent_to.flatMap((p) => p.teams))];
    const acted = await actedSince(deps.pool, x.kind, x.program_id, [{ at: x.at, teams }], now);
    const done = teams.filter((t) => acted.has(`${x.at.toISOString()}|${t}`)).sort((a, b) => a.localeCompare(b));
    if (done.length)
      out.push({ id: x.id, program: x.program, kind: x.kind, title: WEEKLY[x.kind].title, at: x.at.toISOString(), coaches: x.recipients, teams: teams.length, done });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}
