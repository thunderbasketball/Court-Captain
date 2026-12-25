// Tryout withdraw (Earl, Dec 25): a parent withdraws their player from a Season's tryouts (👪 My family or the tryout
// form), or a Director of Programs does it for them (📣 Tryout registration). The sign-up is kept, marked withdrawn with
// who and when, so evaluations and notes stay; the player comes off the check-in lists of tryouts still to come, and off
// the Spring roster board and offers (season_players.withdrawn). Not once they're on a team or have an open offer.
// Registering again (lib/tryout-signup) clears it. The parents get an email.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { orgHasArea } from "./org-admin";
import { withTx, type Queryable } from "./sql";

type Deps = { pool: Pool; now: () => Date; send?: (m: Mail) => Promise<void> };
type Result = { ok: true } | { ok: false; message: string };
const VIEW_ONLY = "You're viewing the app as someone else, so nothing can be changed.";
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);

async function withdraw(deps: Deps, q: Queryable, signupId: string, by: string): Promise<Result & { mail?: Mail[] }> {
  const s = (
    await q.query<{ first: string; program: string; season: string; org: string; withdrawn: boolean; emails: string[] }>(
      `select s.first_name as first, s.program_id::text as program, p.name as season, p.org, s.withdrawn_at is not null as withdrawn,
              array_remove(array[s.parent_email, s.parent2_email], null) as emails
         from tryout_signups s join player_programs p on p.id = s.program_id where s.id = $1 for update of s`,
      [signupId],
    )
  ).rows[0];
  if (!s) return { ok: false, message: "That sign-up is gone." };
  if (s.withdrawn) return { ok: true };
  const rid = `tryout-${signupId}`;
  if ((await q.query("select 1 from team_players where registrant_id = $1", [rid])).rowCount)
    return { ok: false, message: `${s.first} is on a team now. Ask the Director to take them off it.` };
  if ((await q.query("select 1 from roster_offers where registrant_id = $1 and status in ('offered', 'accepted')", [rid])).rowCount)
    return { ok: false, message: `${s.first} has a team offer. Decline it first, or ask the Director.` };
  const now = deps.now();
  await q.query("update tryout_signups set withdrawn_at = $2, withdrawn_by = $3 where id = $1", [signupId, now, by]);
  // Off the check-in lists of tryouts still to come (a tryout already held keeps its check-in).
  await q.query(
    "delete from event_attendees a using events e where e.id = a.event_id and a.registrant_id = $1 and e.starts_at > $2",
    [rid, now],
  );
  const mail = [...new Set(s.emails.map((e) => e.toLowerCase()))].map((to) => ({
    to,
    subject: `${s.first} is withdrawn from ${s.season} tryouts`,
    text: `${s.first} is withdrawn from ${s.season} tryouts and is off their check-in lists.\n\nChanged your mind? Register ${s.first} again from the same tryout link while tryouts are still open.`,
  }));
  return { ok: true, mail };
}

async function sendAll(deps: Deps, mail: Mail[] | undefined) {
  for (const m of mail ?? [])
    try {
      await deps.send?.(m);
    } catch (e) {
      console.error("Tryout withdraw email failed:", e);
    }
}

// A parent: their own family player's sign-up for this Season.
export async function withdrawMyPlayer(deps: Deps, viewer: SessionUser, programId: unknown, playerId: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: VIEW_ONLY };
  if (!isId(programId) || !isId(playerId)) return { ok: false, message: "That player isn't on your account." };
  const r = await withTx(deps.pool, async (q) => {
    const s = await q.query<{ id: string }>(
      `select s.id::text from tryout_signups s
         join family_players p on p.id = s.family_player_id
         join family_guardians g on g.player_id = p.id
         join users u on u.cell = g.cell and u.coach_id = $3
        where s.program_id = $1 and s.family_player_id = $2 and s.withdrawn_at is null limit 1`,
      [programId, playerId, viewer.coachId],
    );
    if (!s.rows[0]) return { ok: false as const, message: "That player isn't registered for these tryouts on your account." };
    return withdraw(deps, q, s.rows[0].id, viewer.coachId);
  });
  if (r.ok) await sendAll(deps, r.mail);
  return r.ok ? { ok: true } : r;
}

// A Director of Programs of the Season's organization (a parent who called or texted).
export async function withdrawSignup(deps: Deps, viewer: SessionUser, signupId: unknown): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: VIEW_ONLY };
  if (!isId(signupId)) return { ok: false, message: "That sign-up is gone." };
  const org = (
    await deps.pool.query<{ org: string }>(
      "select p.org from tryout_signups s join player_programs p on p.id = s.program_id where s.id = $1",
      [signupId],
    )
  ).rows[0]?.org;
  if (!org) return { ok: false, message: "That sign-up is gone." };
  if (!(await orgHasArea(deps.pool, viewer.coachId, org as Parameters<typeof orgHasArea>[2], "players", "practices")))
    return { ok: false, message: "Only a Director of Programs can withdraw a player." };
  const r = await withTx(deps.pool, (q) => withdraw(deps, q, signupId, viewer.coachId));
  if (r.ok) await sendAll(deps, r.mail);
  return r.ok ? { ok: true } : r;
}

// Where a parent's registered player stands (Dec 25), so the form shows the right option: Withdraw, decline the offer,
// or Ask to leave the team (the team, and whether they've asked already).
export type TryoutStanding = { team: { id: string; name: string; asked: boolean } | null; offer: boolean };
export async function tryoutStanding(q: Pick<Queryable, "query">, programId: string, playerIds: string[]): Promise<Map<string, TryoutStanding>> {
  if (!playerIds.length) return new Map();
  const r = await q.query<{ pid: string; team: string | null; name: string | null; asked: boolean; offer: boolean }>(
    `select s.family_player_id::text as pid, t.id::text as team, t.name,
            exists (select 1 from leave_requests l where l.team_id = t.id and l.registrant_id = 'tryout-' || s.id) as asked,
            exists (select 1 from roster_offers o where o.registrant_id = 'tryout-' || s.id and o.status = 'offered') as offer
       from tryout_signups s
       left join team_players p on p.registrant_id = 'tryout-' || s.id
       left join teams t on t.id = p.team_id
      where s.program_id = $1 and s.family_player_id::text = any($2::text[]) and s.withdrawn_at is null
      order by t.name nulls last`,
    [programId, playerIds],
  );
  const out = new Map<string, TryoutStanding>();
  for (const x of r.rows)
    if (!out.has(x.pid)) out.set(x.pid, { team: x.team ? { id: x.team, name: x.name!, asked: x.asked } : null, offer: x.offer });
  return out;
}

const cleanReason = (v: unknown) => {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  if (!t) return null;
  return t.length <= 300 && !/^[=+\-@]/.test(t) ? t : undefined;
};

// A parent asks for their player to leave the team (on it through this Season's tryouts). Once per team and player.
export async function askToLeave(
  deps: Deps,
  viewer: SessionUser,
  input: { programId: unknown; playerId: unknown; teamId: unknown; reason?: unknown },
): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: VIEW_ONLY };
  if (!isId(input.programId) || !isId(input.playerId) || !isId(input.teamId)) return { ok: false, message: "That player isn't on your account." };
  const reason = cleanReason(input.reason);
  if (reason === undefined) return { ok: false, message: "Keep the reason under 300 characters (or leave it blank)." };
  const r = await withTx(deps.pool, async (q) => {
    const s = (
      await q.query<{ rid: string; first: string; last: string; team: string; season: string; org: string }>(
        `select 'tryout-' || s.id as rid, pp.org, s.first_name as first, s.last_name as last, t.name as team, pp.name as season
           from tryout_signups s
           join player_programs pp on pp.id = s.program_id
           join family_guardians g on g.player_id = s.family_player_id
           join users u on u.cell = g.cell and u.coach_id = $4
           join team_players p on p.registrant_id = 'tryout-' || s.id and p.team_id = $3
           join teams t on t.id = p.team_id
          where s.program_id = $1 and s.family_player_id = $2 limit 1`,
        [input.programId, input.playerId, input.teamId, viewer.coachId],
      )
    ).rows[0];
    if (!s) return { ok: false as const, message: "That player isn't on that team on your account." };
    const ins = await q.query(
      `insert into leave_requests (team_id, registrant_id, reason, asked_by, asked_at) values ($1, $2, $3, $4, $5)
       on conflict (team_id, registrant_id) do nothing`,
      [input.teamId, s.rid, reason, viewer.coachId, deps.now()],
    );
    if (!ins.rowCount) return { ok: true as const, mail: [] as Mail[] };
    const to = (
      await q.query<{ email: string }>(
        `select distinct coalesce(u.verified_email, u.email) as email from users u
          where coalesce(u.verified_email, u.email) is not null
            and ((has_role(u.coach_id, $2, 'Director')
                  and exists (select 1 from active_director_areas a where a.coach_id = u.coach_id and a.org = $2 and a.area = 'teams'))
              or exists (select 1 from team_staff st where st.team_id = $1 and st.coach_id = u.coach_id and st.role = 'HeadCoach')
              or (not exists (select 1 from active_director_areas a where a.org = $2 and a.area = 'teams')
                  and has_role(u.coach_id, $2, 'Owner')))
          order by 1`,
        [input.teamId, s.org],
      )
    ).rows.map((x) => x.email);
    const who = `${viewer.firstName} ${viewer.lastName}`.trim();
    const mail = to.map((t) => ({
      to: t,
      subject: `${s.first} ${s.last}'s parent asked to leave ${s.team}`,
      text: [
        `${who} asked for ${s.first} ${s.last} to leave ${s.team} (${s.season}).`,
        reason ? `Reason: ${reason}` : "",
        "",
        "Open the team's Roster to take them off (and refund on the Payments card if needed).",
      ]
        .filter((l, i) => l || i === 2)
        .join("\n"),
    }));
    return { ok: true as const, mail };
  });
  if (r.ok) await sendAll(deps, r.mail);
  return r.ok ? { ok: true } : r;
}

// A team's open requests to leave (players still on it), for its Roster card: who asked, when and why.
export async function leaveRequests(q: Pick<Queryable, "query">, teamId: string): Promise<Map<string, { by: string; at: string; reason: string | null }>> {
  const r = await q.query<{ rid: string; by: string; at: Date; reason: string | null }>(
    `select l.registrant_id as rid, trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) as by, l.asked_at as at, l.reason
       from leave_requests l join team_players p on p.team_id = l.team_id and p.registrant_id = l.registrant_id
       left join users u on u.coach_id = l.asked_by
      where l.team_id = $1`,
    [teamId],
  );
  return new Map(r.rows.map((x) => [x.rid, { by: x.by, at: new Date(x.at).toISOString(), reason: x.reason }]));
}
