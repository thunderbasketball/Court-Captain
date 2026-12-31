// 📋 Get set up (Earl, Dec 31: a clean start for organizations joining): a Club's, School's or Organization's first steps,
// at the top of the new view for its Owners, Admins and Directors. Each step ticks itself from what's in the app (nobody
// checks boxes); the card is gone once every step is done. Not now puts it away for a month (Earl, Dec 31: "time that out
// for a month"), then it asks again while a step is left (org_setup_hidden: who and when, the latest Not now).
import type { SessionUser } from "./auth/service";
import { abilitiesFrom, orgFeatureKeys } from "./features";
import { isOrgAdmin } from "./org-admin";
import type { OrgSlug } from "./orgs";
import type { Queryable } from "./sql";

export type SetupStep = { key: "logo" | "teams" | "coaches" | "register" | "gym"; label: string; done: boolean; optional?: boolean; how: string };
export type SetupView = { org: string; steps: SetupStep[]; done: number; required: number };

const KINDS = new Set(["Club", "School", "Organization"]);

// May this person see and hide the card: an Owner or Admin (CourtCaptain staff pass), or a Director there.
async function may(q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug): Promise<boolean> {
  if (await isOrgAdmin(q, viewer.coachId, org)) return true;
  const r = await q.query<{ ok: boolean }>("select has_role($1, $2, 'Director') as ok", [viewer.coachId, org]);
  return !!r.rows[0]?.ok;
}

// Null: not shown (not this kind of organization, not staff there, hidden, or every required step done).
export const SNOOZE_DAYS = 30;

export async function setupView(q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug, now = new Date()): Promise<SetupView | null> {
  // Thunder and Scenic City keep their teams, coaches and logos in their own tables, and are set up (Earl, Dec 31).
  if (org === "thunder" || org === "scenic-city") return null;
  if (!(await may(q, viewer, org))) return null;
  const r = await q.query<{ kind: string; logo: boolean; teams: number; no_head: number; registered: boolean; gyms: number; hidden: boolean }>(
    `select o.kind, o.logo is not null as logo,
            (select count(*)::int from org_teams t where t.org = o.slug) as teams,
            (select count(*)::int from org_teams t where t.org = o.slug
                and not exists (select 1 from org_team_coaches c where c.team_id = t.id and c.role = 'HeadCoach')) as no_head,
            exists (select 1 from scenic_registrations g join scenic_teams st on st.id = g.team_id
                      join org_teams t on t.id = st.org_team_id where t.org = o.slug) as registered,
            (select count(*)::int from gyms y where y.org = o.slug) as gyms,
            exists (select 1 from org_setup_hidden h where h.org = o.slug and h.hidden_at > $2::timestamptz - interval '${SNOOZE_DAYS} days') as hidden
       from organizations o where o.slug = $1`,
    [org, now],
  );
  const o = r.rows[0];
  if (!o || !KINDS.has(o.kind) || o.hidden) return null;
  const steps: SetupStep[] = [
    { key: "logo", label: "Add your logo", done: o.logo, how: "Tap ⚙ at the top → Logo." },
    { key: "teams", label: "Add your teams", done: o.teams > 0, how: "Open 🏀 Teams and tap +." },
    {
      key: "coaches",
      label: o.teams > 0 && o.no_head > 0 ? `Give each team a Head Coach (${o.no_head} without one)` : "Give each team a Head Coach",
      done: o.teams > 0 && o.no_head === 0,
      how: "Open 🏀 Teams, open a team and pick its Head Coach.",
    },
    { key: "register", label: "Register a team for an event", done: o.registered, how: "Open 📝 Register Teams and tap Register teams on an event." },
  ];
  // Its gym only when it has a use for one (Earl, Dec 31: don't mention it otherwise): it hosts games (CourtSync) or has
  // practice slots (CourtPlayers / CourtPractice).
  const can = abilitiesFrom(await orgFeatureKeys(q, org), false);
  if (can.has("hosting-available") || can.has("practice"))
    steps.push({ key: "gym", label: "Add your gym", done: o.gyms > 0, how: "Open Facilities and tap +." });
  const required = steps.filter((s) => !s.optional);
  const done = required.filter((s) => s.done).length;
  if (done === required.length) return null;
  return { org, steps, done, required: required.length };
}

// Not now: put away for everyone in the organization for a month (who and when recorded; a later Not now restarts it).
export async function hideSetup(q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug, now: Date) {
  if (!(await may(q, viewer, org))) return { ok: false as const, message: "Only the organization's Owners, Admins and Directors can put it away." };
  await q.query(
    `insert into org_setup_hidden (org, hidden_by, hidden_at) values ($1, $2, $3)
     on conflict (org) do update set hidden_by = excluded.hidden_by, hidden_at = excluded.hidden_at`,
    [org, `${viewer.firstName} ${viewer.lastName}`, now],
  );
  return { ok: true as const };
}
