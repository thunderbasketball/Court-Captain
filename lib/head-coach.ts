// An organization's Owners and Admins edit anyone on a team's staff (Head Coach, Assistant Coach, Team Manager, Team
// Parent; Thunder and every organization). The user ID never changes; everything else about them can: first and last
// name, cell, email and role.
// - A new cell is the same person's new number: their login moves to it and starts over (starter PIN 1234, email
//   confirmed again, signed out). A cell that's another person's login is refused (Remove and add them instead), unless
//   that person is on this team's staff (two cells entered backwards): `swapCells` trades the two (both start over);
//   without it, the answer names them (`swapWith`, `swapKind` "cells") so the screen can offer Swap cells.
// - A blank email clears it; a new email is confirmed with a code at their next login. A Head Coach's team (and every
//   team they head) is renamed to match their last name. The League's copies of their name and cell follow.
// - Role (`newRole`): Head Coach ↔ Assistant Coach, Team Manager or Team Parent. A Head Coach moved to another role leaves
//   the team TBD (renamed so) until a new Head Coach is set; someone becomes Head Coach only while the team has none, or
//   by swapping (`swapRole`: the one holding that role takes this person's old role, one transaction; without it, the
//   answer names them, `swapKind` "role", so the screen can offer Swap roles). Thunder keeps one person per role. A coach
//   role gives the organization's Coach role; leaving the coach roles takes it away when they coach none of its teams.
import { staffLimit } from "./staff-limits";
import type { Pool, PoolClient } from "pg";
import type { SessionUser } from "./auth/service";
import { cleanEmail, cleanName } from "./auth/validate";
import { isOrgAdmin, isThunderAdmin } from "./org-admin";
import { isOrgSlug } from "./orgs";
import { normalizeCell } from "./phone";
import { withTx } from "./sql";
import { rename } from "./teams";
import { renameOrgTeam } from "./org-teams";

type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true; newLogin: boolean; swapped?: string; cellChanged?: boolean } | { ok: false; message: string; swapWith?: string; swapKind?: "role" | "cells" };
class EditError extends Error {}
class SwapAsk extends Error {
  constructor(
    message: string,
    readonly swapWith: string,
    readonly kind: "role" | "cells" = "role",
  ) {
    super(message);
  }
}

const ROLES = ["HeadCoach", "AsstCoach", "Manager", "TeamParent"];
const COACHES = ["HeadCoach", "AsstCoach"];
const SWAP_TEMP = "0000000000"; // a cell no one has, held for a moment while two cells trade
const LABEL: Record<string, string> = { HeadCoach: "Head Coach", AsstCoach: "Assistant Coach", Manager: "Team Manager", TeamParent: "Team Parent" };

export type StaffEditInput = {
  coachId: unknown;
  role: unknown;
  first: unknown;
  last: unknown;
  cell: unknown;
  email: unknown;
  newRole?: unknown; // their role from now on (not sent: the same)
  swapRole?: unknown; // true: the person holding the new role takes this person's old role
  swapCells?: unknown; // true: trade cells with the person on this team's staff who has the cell entered
};

export async function editTeamStaff(deps: Deps, viewer: SessionUser, org: unknown, teamId: unknown, input: StaffEditInput): Promise<Result> {
  if (!isOrgSlug(org)) return { ok: false, message: "That organization doesn't exist." };
  if (typeof teamId !== "string" || !/^\d{1,18}$/.test(teamId)) return { ok: false, message: "That team no longer exists." };
  const admin = (org === "thunder" && isThunderAdmin(viewer)) || (await isOrgAdmin(deps.pool, viewer.coachId, org));
  if (!admin) return { ok: false, message: "Only an Owner or Admin can change the team's staff." };
  const role = typeof input.role === "string" && ROLES.includes(input.role) ? input.role : null;
  if (!role || typeof input.coachId !== "string" || !/^\d{7}$/.test(input.coachId))
    return { ok: false, message: "That person isn't on this team's staff." };
  const oldId = input.coachId;
  const finalRole = input.newRole === undefined || input.newRole === null ? role : ROLES.includes(String(input.newRole)) ? String(input.newRole) : null;
  if (!finalRole) return { ok: false, message: "Pick Head Coach, Assistant Coach, Team Manager or Team Parent." };
  const first = cleanName(input.first);
  const last = cleanName(input.last);
  if (!first || !last) return { ok: false, message: "Enter a first and last name (letters only)." };
  const cell = typeof input.cell === "string" ? normalizeCell(input.cell) : null;
  if (!cell) return { ok: false, message: "Enter their 10-digit cell number." };
  const emailText = typeof input.email === "string" ? input.email.trim() : "";
  const email = emailText ? cleanEmail(emailText) : null;
  if (emailText && !email) return { ok: false, message: "That email doesn't look right." };
  const who = `${viewer.firstName} ${viewer.lastName}`;
  const now = deps.now();
  const thunder = org === "thunder";
  const staff = thunder ? "team_staff" : "org_team_coaches";
  try {
    let swapped: string | undefined; // the one who swapped roles with this person
    let swapRoleWith: string | null = null;
    let cellChanged = false;
    const newLogin = await withTx(deps.pool, async (q) => {
      const t = await q.query(thunder ? "select 1 from teams where id = $1 for update" : "select 1 from org_teams where id = $1 and org = $2 for update", thunder ? [teamId] : [teamId, org]);
      if (!t.rowCount) throw new EditError("That team no longer exists.");
      const row = await q.query(`select 1 from ${staff} where team_id = $1 and coach_id = $2 and role = $3`, [teamId, oldId, role]);
      if (!row.rowCount) throw new EditError("That person isn't on this team's staff any more.");
      const cur = await q.query<{ cell: string | null }>("select cell from users where coach_id = $1 for update", [oldId]);
      const personId = oldId; // the user ID never changes: everything else about them can
      const made = false;
      const oldCell = cur.rows[0]?.cell;
      if (!oldCell) throw new EditError("That person isn't on this team's staff any more.");
      if (oldCell !== cell) {
        // A new cell for the same person: free, or someone else's.
        const other = (
          await q.query<{ coach_id: string; first: string; last: string; here: boolean }>(
            `select u.coach_id, u.first_name as first, u.last_name as last,
                    exists (select 1 from ${staff} s where s.team_id = $2 and s.coach_id = u.coach_id) as here
               from users u where u.cell = $1 for update`,
            [cell, teamId],
          )
        ).rows[0];
        if (other && !other.here)
          throw new EditError(
            `That cell is ${other.first} ${other.last}'s login. Each person has their own cell: to put ${other.first} ${other.last} in this spot, Remove this person and add them.`,
          );
        if (other && input.swapCells !== true)
          throw new SwapAsk(`That cell is ${other.first} ${other.last}'s, on this team's staff. Entered backwards? Swap cells to trade them.`, `${other.first} ${other.last}`, "cells");
        if (other) {
          if ((await q.query("select 1 from users where cell = $1", [SWAP_TEMP])).rowCount) throw new EditError("Couldn't swap the cells just now. Please try again.");
          await q.query("update users set cell = $2 where coach_id = $1", [other.coach_id, SWAP_TEMP]);
          await q.query("update users set cell = $2 where coach_id = $1", [oldId, cell]);
          await q.query("update users set cell = $2 where coach_id = $1", [other.coach_id, oldCell]);
          swapped = `${other.first} ${other.last}`;
        } else await q.query("update users set cell = $2 where coach_id = $1", [oldId, cell]);
        // A login moved to another phone: it starts over (starter PIN 1234, email confirmed again; signed out).
        const ids = other ? [oldId, other.coach_id] : [oldId];
        await q.query("update users set pin_hash = null, verified_email = null where coach_id = any($1::text[])", [ids]);
        await q.query("delete from sessions where coach_id = any($1::text[])", [ids]);
        await q.query("delete from pin_lockouts where cell = any($1::text[])", [[cell, oldCell]]);
        await q.query("delete from email_codes where cell = any($1::text[])", [[cell, oldCell]]);
        // The League's copies of staff kept with their cell follow.
        await q.query("update scenic_team_staff s set cell = u.cell from users u where u.coach_id = s.coach_id and s.coach_id = any($1::text[])", [ids]);
        cellChanged = true;
      }
      // Their name and email (a blank email clears it).
      await q.query("update users set first_name = $2, last_name = $3, email = $4, updated_at = $5, updated_by = $6 where coach_id = $1", [
        oldId,
        first,
        last,
        email,
        now,
        who,
      ]);
      await q.query("update scenic_team_staff set first_name = $2, last_name = $3, email = $4 where coach_id = $1", [oldId, first, last, email]);
      // A new role: Head Coach only while the team has none; Thunder keeps one person per role (Kindergarten and 1st
      // Grade teams: 2 Assistant Coaches; lib/staff-limits.ts).
      if (finalRole !== role) {
        const held = await q.query<{ who: string; id: string }>(
          `select u.first_name || ' ' || u.last_name as who, s.coach_id as id from ${staff} s join users u on u.coach_id = s.coach_id
            where s.team_id = $1 and s.role = $2 and s.coach_id <> $3`,
          [teamId, finalRole, personId],
        );
        const grades = thunder ? ((await q.query<{ grades: string[] }>("select grades from teams where id = $1", [teamId])).rows[0]?.grades ?? []) : [];
        const full = held.rows.length >= (thunder ? staffLimit(finalRole, grades) : 1) && (thunder || finalRole === "HeadCoach");
        // The one holding that role: swap (they take this person's old role), or ask first.
        const other = full && held.rows.length === 1 && held.rows[0].id !== personId ? held.rows[0] : null;
        if (full && !other)
          throw new EditError(`This team already has ${held.rows.length} ${LABEL[finalRole]}s. Remove or change one first, then make ${first} ${last} ${LABEL[finalRole]}.`);
        if (other && input.swapRole !== true)
          throw new SwapAsk(
            `This team already has a ${LABEL[finalRole]} (${other.who}). Swap roles: ${first} ${last} becomes ${LABEL[finalRole]} and ${other.who} becomes ${LABEL[role]}.`,
            other.who,
          );
        if (other) {
          // Out first, then in its old role once it's free (one Head Coach, and one per role at Thunder).
          if (thunder && (await q.query("select 1 from team_staff where team_id = $1 and coach_id = $2 and role = $3", [teamId, other.id, role])).rowCount)
            throw new EditError(`${other.who} is already ${LABEL[role]} on this team.`);
          await q.query(`delete from ${staff} where team_id = $1 and coach_id = $2 and role = $3`, [teamId, other.id, finalRole]);
          swapRoleWith = other.id;
          swapped = other.who;
        }
        if (thunder) {
          const mine = await q.query("select 1 from team_staff where team_id = $1 and coach_id = $2 and role = $3", [teamId, personId, finalRole]);
          if (mine.rowCount) throw new EditError(`${first} ${last} is already ${LABEL[finalRole]} on this team.`);
        }
        await q.query(`update ${staff} set role = $4, added_by = $5, added_at = $6 where team_id = $1 and coach_id = $2 and role = $3`, [
          teamId,
          personId,
          role,
          finalRole,
          who,
          now,
        ]);
        if (swapRoleWith)
          await q.query(`insert into ${staff} (team_id, coach_id, role, added_by, added_at) values ($1, $2, $3, $4, $5)`, [teamId, swapRoleWith, role, who, now]);
        // A new Head Coach replaces a coach still waiting for a cell.
        if (finalRole === "HeadCoach")
          await q.query(`update ${thunder ? "teams" : "org_teams"} set coach_first = null, coach_last = null where id = $1`, [teamId]);
      }
      // The organization's Coach role follows the coach roles.
      if (COACHES.includes(finalRole) && (personId !== oldId || !COACHES.includes(role)))
        await q.query("select set_role($1, $2, 'Coach', true, $3), set_role($1, $2, 'Request', false, $3)", [personId, org, who]);
      if (!thunder && COACHES.includes(role) && !COACHES.includes(finalRole)) await dropCoachIfIdle(q, org, personId, who);
      // The one swapped: the Coach role follows them too.
      if (swapRoleWith && COACHES.includes(role)) await q.query("select set_role($1, $2, 'Coach', true, $3), set_role($1, $2, 'Request', false, $3)", [swapRoleWith, org, who]);
      if (swapRoleWith && !thunder && !COACHES.includes(role)) await dropCoachIfIdle(q, org, swapRoleWith, who);
      // A league's copy of this team (Scenic City) follows its Head Coach, or none (Thunder's follows in rename()).
      if (!thunder && (role === "HeadCoach" || finalRole === "HeadCoach"))
        await q.query(
          "update scenic_teams set coach_id = (select coach_id from org_team_coaches where team_id = $1 and role = 'HeadCoach' limit 1) where org_team_id = $1",
          [teamId],
        );
      // Team names carry the Head Coach's last name (or TBD without one): this team, and every team the person heads.
      if (role === "HeadCoach" || finalRole === "HeadCoach")
        await (thunder ? rename(q, teamId, role === "HeadCoach" && finalRole !== "HeadCoach" && !swapRoleWith) : renameOrgTeam(q, org, teamId));
      await renameHeaded(q, personId);
      if (swapRoleWith) await renameHeaded(q, swapRoleWith);
      return made;
    });
    return { ok: true, newLogin, ...(swapped ? { swapped } : {}), ...(cellChanged ? { cellChanged } : {}) };
  } catch (e) {
    if (e instanceof EditError) return { ok: false, message: e.message };
    if (e instanceof SwapAsk) return { ok: false, message: e.message, swapWith: e.swapWith, swapKind: e.kind };
    throw e;
  }
}

async function renameHeaded(q: PoolClient, coachId: string) {
  const th = await q.query<{ id: string }>("select team_id::text as id from team_staff where coach_id = $1 and role = 'HeadCoach' order by 1", [coachId]);
  for (const t of th.rows) await rename(q, t.id);
  const ot = await q.query<{ id: string; org: string }>(
    `select t.id::text, t.org from org_team_coaches c join org_teams t on t.id = c.team_id
     where c.coach_id = $1 and c.role = 'HeadCoach' order by t.org, t.id`,
    [coachId],
  );
  for (const t of ot.rows) await renameOrgTeam(q, t.org, t.id);
}

// Someone no longer coaching any of the organization's teams loses its Coach role.
async function dropCoachIfIdle(q: PoolClient, org: string, coachId: string, who: string) {
  const still = await q.query(
    `select 1 from org_team_coaches c join org_teams t on t.id = c.team_id
     where t.org = $1 and c.coach_id = $2 and c.role in ('HeadCoach', 'AsstCoach') limit 1`,
    [org, coachId],
  );
  if (!still.rowCount) await q.query("select set_role($1, $2, 'Coach', false, $3)", [coachId, org, who]);
}
