// Which Job Aids a person sees (lib/job-aids.ts; 🧰 Job Aids beside their name in the header): only the ones for roles
// they hold, read fresh each time it's opened:
// - coach: a Head or Assistant Coach of any team (Thunder's, an organization's, a League team).
// - host: an Owner, Admin or Director of Facilities of an organization that hosts games.
// - gate: its Gate Workers (and the host roles above).
// - scores: its Owners, Admins and Scorers (who may enter its scores).
// - league: a Director of Events or Scheduler of an organization that runs programs (a League).
// - officials: a Director of Officials or Scheduler of an officials group.
// - referee: anyone who officiates for an officials group.
// - Any organization's Owners and Admins see every role's aids, to help their people.
import type { SessionUser } from "./auth/service";
import { canHost } from "./facilities";
import type { JobAidNeed } from "./job-aids";
import { isThunderAdmin, orgHasArea } from "./org-admin";
import { isOrgSlug } from "./orgs";
import type { Queryable } from "./sql";

type Q = Pick<Queryable, "query">;

export async function jobAidNeeds(q: Q, user: SessionUser): Promise<JobAidNeed[]> {
  const r = await q.query<{ coach: boolean; admin: boolean; referee: boolean; orgs: string[] }>(
    `select exists (select 1 from org_team_coaches where coach_id = $1 and role in ('HeadCoach', 'AsstCoach'))
            or exists (select 1 from team_staff where coach_id = $1 and role in ('HeadCoach', 'AsstCoach'))
            or exists (select 1 from scenic_teams where coach_id = $1)
            or exists (select 1 from scenic_team_staff where coach_id = $1 and role in ('AsstCoach', 'AsstCoach2')) as coach,
            exists (select 1 from org_roles where coach_id = $1 and role in ('Owner', 'Admin')) as admin,
            exists (select 1 from org_officials where coach_id = $1) as referee,
            coalesce((select array_agg(distinct org) from org_roles where coach_id = $1 and role not in ('Request', 'Coach')), '{}') as orgs`,
    [user.coachId],
  );
  const all = ["coach", "host", "gate", "scores", "league", "officials", "referee"] as const;
  if (r.rows[0]?.admin || isThunderAdmin(user)) return [...all]; // Owners and Admins: every role's aids
  const out = new Set<JobAidNeed>();
  if (r.rows[0]?.coach) out.add("coach");
  if (r.rows[0]?.referee) out.add("referee");
  const orgs = [...new Set([...(r.rows[0]?.orgs ?? []), ...(user.hasThunderRole ? ["thunder"] : [])])].filter(isOrgSlug);
  for (const org of orgs) {
    if ((await orgHasArea(q, user.coachId, org, "programs")) || (await orgHasArea(q, user.coachId, org, "scheduling"))) out.add("league");
    if ((await orgHasArea(q, user.coachId, org, "officials")) || (await orgHasArea(q, user.coachId, org, "assign"))) out.add("officials");
    if (!(await canHost(q, org))) continue;
    if (await orgHasArea(q, user.coachId, org, "facilities")) out.add("host");
    if (await orgHasArea(q, user.coachId, org, "gate")) out.add("gate");
    if (await orgHasArea(q, user.coachId, org, "scores")) out.add("scores");
  }
  return all.filter((n) => out.has(n));
}
