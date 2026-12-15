// Transfers (SPEC.md section 13): a Director of Events moves a team's Single Day registration in a League from one Game
// Day to another still to come, earlier or later (the team asked: "we can't make Dec 5, put us on Dec 12"; Earl, Dec 15: Jan 9 → Dec 19 too). The old day's registration is cancelled
// and the new one made in one go; its game that day (if any) gets TBD in its place for the Scheduler to fill, as when a
// team is taken off. Each transfer is kept (registration_transfers) with who, when and what each day cost.
// Money: the new day's option against the old one's. A paid registration whose new day costs more owes the difference:
// an invoice (T + its number) is emailed to the team's coaches with the details, and the League's Owners mark it paid.
// A Game Day that has passed moves too, when the team had no game that day (it sat out and the transfer was forgotten);
// the new day is always today or later.
// An unpaid registration simply owes the new total. ALL Season days aren't moved (it plays every Game Day): only its
// Add a 2nd Game days.
import { noteWho } from "./league-activity";
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { isOrgOwner } from "./org-admin";
import { LEAGUE_STAFF_SQL } from "./org-metrics";
import { orgName } from "./org-registry";
import { money, planChoice, type Choice, type ProgramOption, type SingleKind } from "./program-options";
import { gameToTbd } from "./schedule-removal";
import { isProgramsDirector } from "./scenic-programs";
import { withTx, type Queryable } from "./sql";
import { easternDate } from "./time";

type Deps = { pool: Pool; now: () => Date; mail?: (m: Mail) => Promise<void>; appUrl?: string };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };
const ORG = "scenic-city";
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;
class Stop extends Error {}

export const dayName = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const games = (n: number) => (n === 2 ? "2 games" : "1 game");

export type Transfer = {
  id: string;
  teamId: string;
  from: string;
  to: string;
  fromGames: number;
  toGames: number;
  fromCents: number;
  toCents: number;
  owedCents: number;
  why: string | null;
  by: string;
  at: Date;
  emailedTo: string[];
  paidBy: string | null;
  paidAt: Date | null;
};

// Pure: what a day's registration rows are (games that day), and what the new day's rows would be.
export const dayGames = (kinds: SingleKind[]): 1 | 2 => (kinds.includes("single_2") || kinds.includes("single_2nd") ? 2 : 1);
export function newKinds(allSeason: boolean, n: 1 | 2): SingleKind[] | string {
  if (allSeason) return n === 2 ? ["single_2nd"] : "ALL Season already plays 1 game every Game Day: only an added 2nd game moves.";
  return n === 1 ? ["single_1"] : ["single_2"];
}

// Move one team's registration from a Game Day to another still to come. `n`: games on the new day (1 or 2). Returns the transfer.
export async function transferDay(
  deps: Deps,
  viewer: SessionUser,
  input: { programId: unknown; teamId: unknown; from: unknown; to: unknown; games: unknown; why?: unknown },
): Promise<Result<{ transfer: Transfer; tbd: number; emailed: string[] }>> {
  const { programId, teamId, from, to } = input;
  const n = input.games === 1 || input.games === "1" ? 1 : input.games === 2 || input.games === "2" ? 2 : null;
  if (!isId(programId) || !isId(teamId)) return { ok: false, message: "Pick a team." };
  if (!isDate(from) || !isDate(to)) return { ok: false, message: "Pick the day to move from and the day to move to." };
  if (!n) return { ok: false, message: "Pick 1 or 2 games on the new day." };
  const why = typeof input.why === "string" ? input.why.replace(/\s+/g, " ").trim().slice(0, 300) || null : null;
  let made: { transfer: Transfer; tbd: number };
  try {
    made = await withTx(deps.pool, async (q) => {
      if (!(await isProgramsDirector(q, viewer))) throw new Stop("Only a Scenic City Admin or Director of Events can transfer a registration.");
      const p = (await q.query<{ kind: string }>("select kind from scenic_programs where id = $1 for share", [programId])).rows[0];
      if (!p) throw new Stop("That program no longer exists.");
      if (p.kind !== "League") throw new Stop("Only a League's Game Days can be transferred.");
      const reg = (
        await q.query<{ all_season: boolean; paid: boolean }>(
          "select all_season, paid from scenic_registrations where program_id = $1 and team_id = $2 for update",
          [programId, teamId],
        )
      ).rows[0];
      if (!reg) throw new Stop("That team isn't registered.");
      const today = easternDate(deps.now());
      if (to === from) throw new Stop("Pick a different Game Day to move to.");
      if (to < today) throw new Stop(`${dayName(to)} has passed: pick a Game Day still to come.`);
      const opts = await q.query<ProgramOption>(`select kind, fee_cents as "feeCents" from scenic_program_options where program_id = $1`, [programId]);
      const dates = (
        await q.query<{ day: string }>(
          `select g.day::text from program_game_days pg join game_days g on g.id = pg.game_day_id where pg.program_id = $1 and pg.kind = 'game' order by g.day`,
          [programId],
        )
      ).rows.map((r) => r.day);
      if (!dates.includes(to)) throw new Stop(`${dayName(to)} isn't one of this League's Game Days.`);
      const rows = (
        await q.query<{ date: string; kind: SingleKind }>(
          `select g.day::text as date, d.kind from scenic_registration_days d join game_days g on g.id = d.game_day_id
            where d.program_id = $1 and d.team_id = $2 for update of d`,
          [programId, teamId],
        )
      ).rows;
      const fromKinds = rows.filter((r) => r.date === from).map((r) => r.kind);
      if (!fromKinds.length)
        throw new Stop(reg.all_season ? `ALL Season plays every Game Day: there's no Single Day on ${dayName(from)} to move.` : `It isn't registered for ${dayName(from)}.`);
      if (rows.some((r) => r.date === to)) throw new Stop(`It's already registered for ${dayName(to)}.`);
      const kinds = newKinds(reg.all_season, n);
      if (typeof kinds === "string") throw new Stop(kinds);
      const merged: Choice = { allSeason: reg.all_season, days: [...rows.filter((r) => r.date !== from), ...kinds.map((kind) => ({ date: to, kind }))] };
      const plan = planChoice(opts.rows, dates, { allSeason: false, days: [] }, merged);
      if ("error" in plan) throw new Stop(plan.error);
      const fee = (k: string) => opts.rows.find((o) => o.kind === k)?.feeCents ?? 0;
      const fromCents = fromKinds.reduce((s, k) => s + fee(k), 0);
      const toCents = kinds.reduce((s, k) => s + fee(k), 0);
      const owed = reg.paid ? Math.max(0, toCents - fromCents) : 0;

      // Its games on the old day: TBD in its place (a game it played against TBD goes). A game with a score stays: refused.
      const old = await q.query<{ id: string; scored: boolean; tbd: boolean }>(
        `select id::text, (score_a is not null or forfeit is not null) as scored, team_b is null as tbd from scenic_matchups
          where program_id = $1 and day = $2::date and $3::bigint in (team_a, team_b) for update`,
        [programId, from, teamId],
      );
      if (old.rows.some((g) => g.scored)) throw new Stop(`Its game on ${dayName(from)} has a score: it can't be transferred.`);
      // A day that has passed with a game against another team: it may have been played, its score not in yet.
      if (from < today && old.rows.some((g) => !g.tbd))
        throw new Stop(`Its game on ${dayName(from)} is still on the schedule with no score: enter the score if it was played, or take the game off the schedule, then transfer.`);
      for (const g of old.rows) {
        const no = await gameToTbd(q, g.id, teamId);
        if (no) throw new Stop(`${no} Change that game on the Grid first, then transfer.`);
      }
      await noteWho(q, viewer); // who did it, for the League activity log
      await q.query("delete from scenic_team_off where program_id = $1 and team_id = $2 and off = $3", [programId, teamId, from]);
      await q.query(
        `delete from scenic_registration_days d using game_days g
          where g.id = d.game_day_id and d.program_id = $1 and d.team_id = $2 and g.day = $3::date`,
        [programId, teamId, from],
      );
      for (const kind of kinds)
        await q.query(
          `insert into scenic_registration_days (program_id, team_id, game_day_id, kind, registered_by, registered_at)
           select $1, $2, g.id, $4, $5, $6 from game_days g where g.day = $3::date`,
          [programId, teamId, to, kind, by(viewer), deps.now()],
        );
      const ins = await q.query<{ id: string }>(
        `insert into registration_transfers (program_id, team_id, from_day, to_day, from_games, to_games, from_cents, to_cents, owed_cents, why, moved_by, moved_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id::text`,
        [programId, teamId, from, to, dayGames(fromKinds), n, fromCents, toCents, owed, why, by(viewer), deps.now()],
      );
      const t = (await transfersOf(q, programId, teamId)).find((x) => x.id === ins.rows[0].id)!;
      return { transfer: t, tbd: old.rows.length };
    });
  } catch (e) {
    if (e instanceof Stop) return { ok: false, message: e.message };
    throw e;
  }
  // The email (after the change is in): to the team's coaches, the Director copied.
  const emailed = await sendTransferEmail(deps, viewer, made.transfer, programId);
  return { ok: true, ...made, transfer: { ...made.transfer, emailedTo: emailed }, emailed };
}

// The transfers of a program (each team's, newest first), or one team's.
export async function transfersOf(q: Pick<Queryable, "query">, programId: string, teamId?: string): Promise<Transfer[]> {
  const r = await q.query<Transfer>(
    `select id::text, team_id::text as "teamId", from_day::text as "from", to_day::text as "to", from_games as "fromGames", to_games as "toGames",
            from_cents as "fromCents", to_cents as "toCents", owed_cents as "owedCents", why, moved_by as "by", moved_at as "at",
            emailed_to as "emailedTo", paid_by as "paidBy", paid_at as "paidAt"
       from registration_transfers where program_id = $1 and ($2::text is null or team_id = $2::bigint) order by moved_at desc, id desc`,
    [programId, teamId ?? null],
  );
  return r.rows;
}

// The days each team has a game against another team on a program's schedule ("program-team-date"): a past one of these isn't offered to move.
export async function gameDaysPlayed(q: Pick<Queryable, "query">, programIds: string[]): Promise<Set<string>> {
  const r = await q.query<{ key: string }>(
    `select distinct m.program_id || '-' || t.team || '-' || m.day::text as key
       from scenic_matchups m cross join lateral (values (m.team_a), (m.team_b)) t(team)
      where m.program_id = any($1::bigint[]) and m.team_b is not null`,
    [programIds],
  );
  return new Set(r.rows.map((x) => x.key));
}

// Pure: the Single Days a team's form offers to move: every one still to come, and a past one it had no game on.
export function movableDays(days: { date: string; kind: string }[], today: string, hadGame: (date: string) => boolean): { date: string; kinds: string[] }[] {
  return [...new Set(days.map((d) => d.date))]
    .filter((date) => date >= today || !hadGame(date))
    .sort()
    .map((date) => ({ date, kinds: days.filter((d) => d.date === date).map((d) => d.kind) }));
}

// The email: what moved, and the invoice when the difference is owed. Returns who it went to (none: no coach email on file).
export function transferEmail(t: Transfer, x: { team: string; program: string; league: string; link: string | null }): { subject: string; text: string } {
  const diff = t.toCents - t.fromCents;
  const lines = [
    `${x.team}'s registration in ${x.program} has been transferred:`,
    "",
    `Cancelled: ${dayName(t.from)} (${games(t.fromGames)}, ${money(t.fromCents)})`,
    `Now registered: ${dayName(t.to)} (${games(t.toGames)}, ${money(t.toCents)})`,
    ...(t.why ? [`Note: ${t.why}`] : []),
    `Transferred by ${t.by}`,
    "",
  ];
  if (t.owedCents > 0)
    lines.push(
      `INVOICE T${t.id} from ${x.league}`,
      `${x.team} · ${x.program}`,
      `${dayName(t.to)} (${games(t.toGames)}): ${money(t.toCents)}`,
      `Less ${dayName(t.from)} already paid: -${money(t.fromCents)}`,
      `Amount due: ${money(t.owedCents)}`,
      "",
      `Please pay ${x.league} before ${dayName(t.to)}. It's marked paid when received.`,
      "",
    );
  else if (diff < 0) lines.push(`${dayName(t.to)} costs ${money(-diff)} less. ${x.league} will be in touch about the difference.`, "");
  else lines.push("There's nothing more to pay.", "");
  if (x.link) lines.push(`See your schedule (games are placed before game day): ${x.link}`);
  return {
    subject: t.owedCents > 0 ? `${x.league} invoice T${t.id}: ${x.team} moved to ${dayName(t.to)} · ${money(t.owedCents)} due` : `${x.league}: ${x.team} moved to ${dayName(t.to)}`,
    text: lines.join("\n"),
  };
}

async function sendTransferEmail(deps: Deps, viewer: SessionUser, t: Transfer, programId: string): Promise<string[]> {
  if (!deps.mail) return [];
  const q = deps.pool;
  const facts = (
    await q.query<{ team: string; program: string; org: string | null }>(
      `select st.name as team, p.name as program, coalesce(o.org, case when st.thunder_team_id is not null then 'thunder' end) as org
         from scenic_teams st join scenic_programs p on p.id = $2 left join org_teams o on o.id = st.org_team_id where st.id = $1`,
      [t.teamId, programId],
    )
  ).rows[0];
  if (!facts) return [];
  const to = (
    await q.query<{ email: string }>(
      `select distinct lower(coalesce(u.verified_email, u.email)) as email from (${LEAGUE_STAFF_SQL}) x join users u on u.coach_id = x.coach_id
        where x.team = $1 and u.active and coalesce(u.verified_email, u.email) is not null order by 1`,
      [t.teamId],
    )
  ).rows.map((r) => r.email);
  if (!to.length) return [];
  const me = (await q.query<{ email: string | null }>("select lower(coalesce(verified_email, email)) as email from users where coach_id = $1", [viewer.coachId])).rows[0]?.email;
  const site = (deps.appUrl ?? "").replace(/\/+$/, "");
  const m = transferEmail(t, { team: facts.team, program: facts.program, league: await orgName(q, ORG), link: site && facts.org ? `${site}/login/${facts.org}` : null });
  await deps.mail({ to: to[0], cc: [...to.slice(1), ...(me && !to.includes(me) ? [me] : [])], subject: m.subject, text: m.text });
  await q.query("update registration_transfers set emailed_to = $2 where id = $1", [t.id, to]);
  return to;
}

// The League's Owners: the transfer's invoice was paid (a check, cash), or not after all (`paid` false).
export async function markTransferPaid(deps: Deps, viewer: SessionUser, id: unknown, paid: boolean): Promise<Result> {
  if (!isId(id)) return { ok: false, message: "That invoice no longer exists." };
  if (!(await isOrgOwner(deps.pool, viewer.coachId, ORG))) return { ok: false, message: "Only a Scenic City Owner can mark an invoice paid." };
  const r = await deps.pool.query(
    "update registration_transfers set paid_by = $2, paid_at = $3 where id = $1 and owed_cents > 0 and (paid_by is null) = $4",
    [id, paid ? by(viewer) : null, paid ? deps.now() : null, paid],
  );
  return r.rowCount ? { ok: true } : { ok: false, message: paid ? "That invoice is already paid." : "That invoice isn't marked paid." };
}
