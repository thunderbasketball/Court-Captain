// A vendor order belongs to the player (SPEC.md section 15): it counts on the team it was sent for and, once they've left that
// team, on whatever team they're on now, so a player who moves isn't ordered again. A player on two teams has each team's own.
import type { PoolClient } from "pg";

// For a query with uniform_vendor_sent s and team_players p: is s this player's, here?
export const SENT_HERE = `(s.registrant_id = p.registrant_id and (s.team_id = p.team_id
  or not exists (select 1 from team_players was where was.registrant_id = s.registrant_id and was.team_id = s.team_id)))`;

type Q = Pick<PoolClient, "query">;

// The same child in every Season (Earl, Dec 24: CourtUniforms step 2): their Winter registration and their Spring tryout
// sign-up are different registrant ids; the same first and last name and birthdate make them one player. `expr` is SQL
// for the registrant id (e.g. p.registrant_id).
export const SAME_PLAYER = (expr: string) => `select ${expr} union
  select y.registrant_id from season_players x join season_players y
    on lower(trim(y.first_name)) = lower(trim(x.first_name)) and lower(trim(y.last_name)) = lower(trim(x.last_name))
   and y.birthdate = x.birthdate
  where x.registrant_id = ${expr} and x.birthdate is not null union
  select z.registrant_id from season_players x join past_registrations z
    on lower(trim(z.first_name)) = lower(trim(x.first_name)) and lower(trim(z.last_name)) = lower(trim(x.last_name))
   and z.birthdate = x.birthdate
  where x.registrant_id = ${expr} and x.birthdate is not null`;

// The newest vendor order (not cancelled) this child went in, for any team in any Season, with the number and size sent.
// Needs team_players p.
export const EVER_ORDER = `select o.order_no, o.sent_at, s.number, s.size
  from uniform_vendor_sent s join uniform_vendor_sends o on o.id = s.send_id
  where o.cancelled_at is null and s.registrant_id in (${SAME_PLAYER("p.registrant_id")})
  order by o.sent_at desc, o.id desc limit 1`;

// Before a player leaves these teams (null: all but `keep`): their uniform there, newest first, to bring along.
export async function uniformToBring(q: Q, registrantId: string, from: string | null, keep: string | null) {
  const r = await q.query<Record<string, unknown>>(
    `select number, size, updated_by, updated_at, needs_uniform_by, needs_uniform_at, order_added_by, order_added_at, unlocked_by, unlocked_at, reorder_by, reorder_at
       from team_uniforms where registrant_id = $1 and ($2::bigint is null or team_id = $2) and team_id::text is distinct from $3
       order by updated_at desc limit 1`,
    [registrantId, from, keep],
  );
  return r.rows[0] ?? null;
}

// After a player joins a team with no uniform info there yet: what they brought (number, size, Needs a uniform and the rest),
// else the number and size they were last ordered, when that order was for a team they're no longer on.
export async function bringUniform(q: Q, registrantId: string, teamId: string, brought: Record<string, unknown> | null): Promise<void> {
  if (brought) {
    await q.query(
      `insert into team_uniforms (team_id, registrant_id, number, size, updated_by, updated_at, needs_uniform_by, needs_uniform_at, order_added_by, order_added_at,
                                  unlocked_by, unlocked_at, reorder_by, reorder_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       on conflict (team_id, registrant_id) do nothing`,
      [
        teamId,
        registrantId,
        brought.number,
        brought.size,
        brought.updated_by,
        brought.updated_at,
        brought.needs_uniform_by,
        brought.needs_uniform_at,
        brought.order_added_by,
        brought.order_added_at,
        brought.unlocked_by,
        brought.unlocked_at,
        brought.reorder_by,
        brought.reorder_at,
      ],
    );
    return;
  }
  await q.query(
    `insert into team_uniforms (team_id, registrant_id, number, size, updated_by, updated_at)
     select p.team_id, p.registrant_id, s.number, s.size, o.sent_by, o.sent_at
       from team_players p join uniform_vendor_sent s on ${SENT_HERE} join uniform_vendor_sends o on o.id = s.send_id
      where p.team_id = $1 and p.registrant_id = $2 and o.cancelled_at is null
      order by o.sent_at desc, o.id desc limit 1
     on conflict (team_id, registrant_id) do nothing`,
    [teamId, registrantId],
  );
}

// A new uniform on its way for a team's player (u: team_uniforms, eo: EVER_ORDER): Needs a uniform, or a re-order, not sent
// to the vendor since.
export const ON_ITS_WAY = (u: string, eo: string) =>
  `((${u}.needs_uniform_at is not null or ${u}.reorder_at is not null) and (${eo}.sent_at is null or greatest(${u}.needs_uniform_at, ${u}.reorder_at) > ${eo}.sent_at))`;
// A parent's order waiting for payment (CourtUniforms step 4): they answered Yes, it isn't on its way, and nothing was sent since.
export const AWAITING = (u: string, eo: string) =>
  `coalesce(${u}.parent_answer = 'yes' and not ${ON_ITS_WAY(u, eo)} and (${eo}.sent_at is null or ${eo}.sent_at < ${u}.parent_at), false)`;
