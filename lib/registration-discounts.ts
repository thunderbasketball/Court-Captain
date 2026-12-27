import type { SessionUser } from "./auth/service";
import { hasFeature } from "./features";
import { isOrgOwner, orgHasArea } from "./org-admin";
import { isOrgSlug, type OrgSlug } from "./orgs";
import type { Queryable } from "./sql";
import { discounted, pickDiscount, type Discount, type DiscountRules } from "./discount-rules";

// Registration discounts (Earl, Dec 26, 2026), one set per organization that runs programs (Scenic City), on Home →
// Discounts, set by its Owners and Directors of Programs:
// - Team-count tiers: a checkout with at least N teams gets X% off every team in it (the highest tier reached).
// - Discount Groups: a named X% off every registration, for the organizations put in the group (each in one group at most).
// At checkout (step 2) the better of the two applies, never both; only teams paid in that one checkout count.

export type DiscountTier = { id: string; minTeams: number; percent: number; setBy: string; setAt: Date };
export type DiscountMember = { org: string; name: string; addedBy: string; addedAt: Date };
export type DiscountGroup = { id: string; name: string; percent: number; setBy: string; setAt: Date; members: DiscountMember[] };
export type DiscountSettings = { tiers: DiscountTier[]; groups: DiscountGroup[]; orgChoices: { slug: string; name: string }[] };
type Result = { ok: true } | { ok: false; message: string };
type Deps = { pool: Pick<Queryable, "query">; now: () => Date };

const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;

// Owners and Directors of Programs of an organization with Programs; never someone viewing as another person.
// ---- At checkout (step 2) ----

// The organization that runs the events (its discounts apply).
const RUNS_EVENTS = "scenic-city";

// The running organization's tiers, and the Discount Group the paying organization is in (none for itself).
export async function discountRules(q: Pick<Queryable, "query">, teamOrg: string): Promise<DiscountRules> {
  const [tiers, group] = await Promise.all([
    q.query<{ min_teams: number; percent: number }>("select min_teams, percent from registration_discount_tiers where org = $1 order by min_teams", [RUNS_EVENTS]),
    q.query<{ name: string; percent: number }>(
      `select g.name, g.percent from discount_group_members m join discount_groups g on g.id = m.group_id
        where m.org = $1 and m.member_org = $2`,
      [RUNS_EVENTS, teamOrg],
    ),
  ]);
  return { tiers: tiers.rows.map((t) => ({ minTeams: t.min_teams, percent: t.percent })), group: group.rows[0] ?? null };
}

// The discount a registration got when it was made (dates added later get the same).
export async function storedDiscount(q: Pick<Queryable, "query">, programId: string, teamId: string): Promise<Discount | null> {
  const r = await q.query<{ percent: number; label: string }>(
    "select discount_percent as percent, discount_label as label from scenic_registrations where program_id = $1 and team_id = $2 and discount_percent is not null",
    [programId, teamId],
  );
  return r.rows[0] ?? null;
}

// Records a checkout's discount on its new registrations.
export async function saveDiscount(q: Pick<Queryable, "query">, programId: string, teamIds: string[], d: Discount | null) {
  if (!d || !teamIds.length) return;
  await q.query("update scenic_registrations set discount_percent = $3, discount_label = $4 where program_id = $1 and team_id = any($2::bigint[])", [
    programId,
    teamIds,
    d.percent,
    d.label.slice(0, 80),
  ]);
}

// A checkout's new registrations (cents > 0) priced with the discount they get: each line's cents after it, its full
// price and percent; `discount`: what's used and how much it saves in all (null: none).
export function applyDiscount<T extends { cents: number }>(
  lines: T[],
  d: Discount | null,
): { lines: (T & { fullCents: number; discountPercent: number | null })[]; discount: (Discount & { savedCents: number }) | null } {
  const out = lines.map((l) => {
    const percent = d && l.cents > 0 ? d.percent : null;
    return { ...l, fullCents: l.cents, cents: discounted(l.cents, percent), discountPercent: percent };
  });
  const saved = out.reduce((n, l) => n + (l.fullCents - l.cents), 0);
  return { lines: out, discount: d && saved > 0 ? { ...d, savedCents: saved } : null };
}

// One organization's lines in one program's checkout (a cart, a requested invoice): new registrations get the checkout's
// discount (the tier their count reaches, or the group); a team already registered (adding dates) keeps its own.
// `teamId`: its League copy, when it has one. Lines with a problem aren't paid, so they don't count.
export async function discountCheckout<T extends { cents: number; registered: boolean; teamId?: string | null; problem?: string | null }>(
  q: Pick<Queryable, "query">,
  programId: string,
  teamOrg: string,
  lines: T[],
): Promise<{ lines: (T & { fullCents: number; discountPercent: number | null })[]; discount: (Discount & { savedCents: number }) | null }> {
  const fresh = lines.filter((l) => !l.registered && !l.problem && l.cents > 0);
  const d = fresh.length ? pickDiscount(await discountRules(q, teamOrg), fresh.length) : null;
  const out = [];
  let saved = 0;
  for (const l of lines) {
    const own = l.registered && l.teamId && l.cents > 0 ? await storedDiscount(q, programId, l.teamId) : null;
    const percent = l.problem || l.cents <= 0 ? null : l.registered ? (own?.percent ?? null) : (d?.percent ?? null);
    const cents = discounted(l.cents, percent);
    if (!l.registered) saved += l.cents - cents;
    out.push({ ...l, fullCents: l.cents, cents, discountPercent: percent });
  }
  return { lines: out, discount: d && saved > 0 ? { ...d, savedCents: saved } : null };
}

export async function canManageDiscounts(q: Pick<Queryable, "query">, viewer: SessionUser, org: OrgSlug): Promise<boolean> {
  if (viewer.actingBy) return false;
  if (!(await hasFeature(q, org, "programs"))) return false;
  return (await isOrgOwner(q, viewer.coachId, org)) || (await orgHasArea(q, viewer.coachId, org, "programs"));
}

export async function discountSettings(q: Pick<Queryable, "query">, org: OrgSlug): Promise<DiscountSettings> {
  const [tiers, groups, members, orgs] = await Promise.all([
    q.query<{ id: string; min_teams: number; percent: number; set_by: string; set_at: Date }>(
      "select id::text, min_teams, percent, set_by, set_at from registration_discount_tiers where org = $1 order by min_teams",
      [org],
    ),
    q.query<{ id: string; name: string; percent: number; set_by: string; set_at: Date }>(
      "select id::text, name, percent, set_by, set_at from discount_groups where org = $1 order by lower(name), id",
      [org],
    ),
    q.query<{ group_id: string; member_org: string; name: string; added_by: string; added_at: Date }>(
      `select m.group_id::text, m.member_org, o.name, m.added_by, m.added_at
         from discount_group_members m join organizations o on o.slug = m.member_org
        where m.org = $1 order by lower(o.name)`,
      [org],
    ),
    q.query<{ slug: string; name: string }>(
      `select o.slug, o.name from organizations o
        where o.slug <> $1 and not exists (select 1 from discount_group_members m where m.org = $1 and m.member_org = o.slug)
        order by lower(o.name)`,
      [org],
    ),
  ]);
  return {
    tiers: tiers.rows.map((t) => ({ id: t.id, minTeams: t.min_teams, percent: t.percent, setBy: t.set_by, setAt: t.set_at })),
    groups: groups.rows.map((g) => ({
      id: g.id,
      name: g.name,
      percent: g.percent,
      setBy: g.set_by,
      setAt: g.set_at,
      members: members.rows
        .filter((m) => m.group_id === g.id)
        .map((m) => ({ org: m.member_org, name: m.name, addedBy: m.added_by, addedAt: m.added_at })),
    })),
    orgChoices: orgs.rows,
  };
}

function wholeNumber(v: unknown, lo: number, hi: number): number | null {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim().replace(/%$/, "").trim() : "";
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n >= lo && n <= hi ? n : null;
}

async function guard(deps: Deps, viewer: SessionUser, orgIn: unknown): Promise<{ org: OrgSlug } | { ok: false; message: string }> {
  if (!isOrgSlug(orgIn)) return { ok: false, message: "Pick an organization." };
  if (!(await canManageDiscounts(deps.pool, viewer, orgIn)))
    return { ok: false, message: "Only the organization's Owners and Directors of Programs can change discounts." };
  return { org: orgIn };
}

// A tier: "N or more teams in one checkout → X% off". Same team count again changes its percent.
export async function saveDiscountTier(deps: Deps, viewer: SessionUser, orgIn: unknown, input: { minTeams?: unknown; percent?: unknown }): Promise<Result> {
  const g = await guard(deps, viewer, orgIn);
  if ("ok" in g) return g;
  const minTeams = wholeNumber(input.minTeams, 2, 100);
  if (minTeams === null) return { ok: false, message: "Enter the number of teams, from 2 to 100." };
  const percent = wholeNumber(input.percent, 1, 100);
  if (percent === null) return { ok: false, message: "Enter the percent off, from 1 to 100." };
  await deps.pool.query(
    `insert into registration_discount_tiers (org, min_teams, percent, set_by, set_at) values ($1, $2, $3, $4, $5)
     on conflict (org, min_teams) do update set percent = $3, set_by = $4, set_at = $5`,
    [g.org, minTeams, percent, by(viewer), deps.now()],
  );
  return { ok: true };
}

export async function removeDiscountTier(deps: Deps, viewer: SessionUser, orgIn: unknown, idIn: unknown): Promise<Result> {
  const g = await guard(deps, viewer, orgIn);
  if ("ok" in g) return g;
  const id = typeof idIn === "string" && /^\d{1,18}$/.test(idIn) ? idIn : null;
  if (!id) return { ok: false, message: "That tier isn't there anymore." };
  const r = await deps.pool.query("delete from registration_discount_tiers where id = $1 and org = $2", [id, g.org]);
  return r.rowCount ? { ok: true } : { ok: false, message: "That tier isn't there anymore." };
}

function groupName(v: unknown): string | null {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s.length >= 1 && s.length <= 60 ? s : null;
}

// A new group (no id) or a change to one (its name and percent).
export async function saveDiscountGroup(deps: Deps, viewer: SessionUser, orgIn: unknown, input: { id?: unknown; name?: unknown; percent?: unknown }): Promise<Result> {
  const g = await guard(deps, viewer, orgIn);
  if ("ok" in g) return g;
  const name = groupName(input.name);
  if (!name) return { ok: false, message: "Name the group (up to 60 letters)." };
  const percent = wholeNumber(input.percent, 1, 100);
  if (percent === null) return { ok: false, message: "Enter the percent off, from 1 to 100." };
  const id = input.id == null || input.id === "" ? null : typeof input.id === "string" && /^\d{1,18}$/.test(input.id) ? input.id : "bad";
  if (id === "bad") return { ok: false, message: "That group isn't there anymore." };
  const clash = await deps.pool.query("select 1 from discount_groups where org = $1 and lower(name) = lower($2) and ($3::bigint is null or id <> $3)", [g.org, name, id]);
  if (clash.rowCount) return { ok: false, message: `There's already a group called ${name}.` };
  if (!id) {
    await deps.pool.query("insert into discount_groups (org, name, percent, set_by, set_at) values ($1, $2, $3, $4, $5)", [g.org, name, percent, by(viewer), deps.now()]);
    return { ok: true };
  }
  const r = await deps.pool.query("update discount_groups set name = $3, percent = $4, set_by = $5, set_at = $6 where id = $1 and org = $2", [
    id,
    g.org,
    name,
    percent,
    by(viewer),
    deps.now(),
  ]);
  return r.rowCount ? { ok: true } : { ok: false, message: "That group isn't there anymore." };
}

export async function removeDiscountGroup(deps: Deps, viewer: SessionUser, orgIn: unknown, idIn: unknown): Promise<Result> {
  const g = await guard(deps, viewer, orgIn);
  if ("ok" in g) return g;
  const id = typeof idIn === "string" && /^\d{1,18}$/.test(idIn) ? idIn : null;
  if (!id) return { ok: false, message: "That group isn't there anymore." };
  const r = await deps.pool.query("delete from discount_groups where id = $1 and org = $2", [id, g.org]);
  return r.rowCount ? { ok: true } : { ok: false, message: "That group isn't there anymore." };
}

// Puts an organization in a group; one already in another of this organization's groups is moved (one group each).
export async function addDiscountMember(deps: Deps, viewer: SessionUser, orgIn: unknown, groupIn: unknown, memberIn: unknown): Promise<Result> {
  const g = await guard(deps, viewer, orgIn);
  if ("ok" in g) return g;
  const groupId = typeof groupIn === "string" && /^\d{1,18}$/.test(groupIn) ? groupIn : null;
  const group = groupId ? await deps.pool.query("select 1 from discount_groups where id = $1 and org = $2", [groupId, g.org]) : null;
  if (!group?.rowCount) return { ok: false, message: "That group isn't there anymore." };
  if (!isOrgSlug(memberIn) || memberIn === g.org) return { ok: false, message: "Pick an organization." };
  const known = await deps.pool.query("select 1 from organizations where slug = $1", [memberIn]);
  if (!known.rowCount) return { ok: false, message: "Pick an organization." };
  await deps.pool.query(
    `insert into discount_group_members (group_id, org, member_org, added_by, added_at) values ($1, $2, $3, $4, $5)
     on conflict (org, member_org) do update set group_id = $1, added_by = $4, added_at = $5`,
    [groupId, g.org, memberIn, by(viewer), deps.now()],
  );
  return { ok: true };
}

export async function removeDiscountMember(deps: Deps, viewer: SessionUser, orgIn: unknown, memberIn: unknown): Promise<Result> {
  const g = await guard(deps, viewer, orgIn);
  if ("ok" in g) return g;
  if (!isOrgSlug(memberIn)) return { ok: false, message: "Pick an organization." };
  const r = await deps.pool.query("delete from discount_group_members where org = $1 and member_org = $2", [g.org, memberIn]);
  return r.rowCount ? { ok: true } : { ok: false, message: "That organization isn't in a group." };
}
