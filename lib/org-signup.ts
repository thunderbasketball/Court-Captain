// Registering a new organization on CourtCaptain (SPEC.md section 14). It's live at once: the person registering is its
// Owner (also Admin and Director). While CourtCaptain is being tested, anyone gets a CourtOrg (CourtClub: teams they register
// into programs) and nothing else; CourtCaptain staff also pick any type and features (those that work for any
// organization today are turned on; the others are recorded as requested).
import type { Pool, PoolClient } from "pg";
import type { SessionUser } from "./auth/service";
import { FEATURES, READY_FOR_ANY_ORG, REQUIRES, featuresChanged, type FeatureKey } from "./features";
import { isPlatformAdmin } from "./platform";
import { slugFor } from "./org-slug";
import { renameAllOrgTeams } from "./org-teams";
import { leagueNameSql } from "./solo-names";
import { syncThunderCopyNames } from "./thunder-leagues";
import { withTx } from "./sql";

export { slugFor };

type Deps = { pool: Pool; now: () => Date };
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

export const ORG_KINDS = ["School", "Club", "League", "Officials", "Organization"] as const;
// Not CourtCaptain staff: these types, with these features, whatever the browser sent.
export const PUBLIC_KINDS = ["School", "Club", "Organization"] as const;
const PUBLIC_FEATURES: FeatureKey[] = ["court-club"];
// How each type reads on the form ("Officials Group"), and what it starts with ticked.
export const KIND_LABEL: Record<(typeof ORG_KINDS)[number], string> = {
  School: "School",
  Club: "Club",
  League: "League",
  Officials: "Officials Group",
  Organization: "Organization",
};
// A League starts with its events and the Scheduler (Earl, Dec 31: starter packs, a clean start for each type).
export const KIND_PRESET: Partial<Record<(typeof ORG_KINDS)[number], FeatureKey[]>> = {
  League: ["court-teams", "court-sync"],
  Officials: ["court-officials", "court-sync"],
};
export const ORG_COLORS = [
  "#1d4ed8",
  "#0f766e",
  "#15803d",
  "#b91c1c",
  "#c2410c",
  "#7c3aed",
  "#be185d",
  "#13294b",
  "#18181b",
] as const;
const MAX_LOGO = 512 * 1024;
const by = (v: SessionUser) => `${v.firstName} ${v.lastName}`;

export type NewOrgInput = { name: unknown; short: unknown; kind: unknown; color: unknown; features: unknown };
export type Logo = { bytes: Uint8Array; type: string } | null;

// Organization names: letters, numbers, spaces and . ' & - , ( ), starting with a letter or number (never a formula).
export const cleanOrgName = (v: unknown, max: number) => {
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/\s+/g, " ");
  return s.length >= 2 && s.length <= max && /^[A-Za-z0-9][A-Za-z0-9 .'&\-,()]*$/.test(s) ? s : null;
};

// The image's real type from its first bytes (PNG, JPEG or WebP), whatever the browser said.
export function logoType(bytes: Uint8Array): string | null {
  const b = (i: number) => bytes[i];
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return "image/png";
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if (String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP")
    return "image/webp";
  return null;
}

export async function createOrganization(
  deps: Deps,
  viewer: SessionUser,
  input: NewOrgInput,
  logo: Logo,
): Promise<Result<{ slug: string; on: FeatureKey[]; requested: FeatureKey[] }>> {
  const name = cleanOrgName(input.name, 60);
  if (!name) return { ok: false, message: "Enter the organization's name: letters, numbers and simple punctuation." };
  const short =
    typeof input.short === "string" && input.short.trim() ? cleanOrgName(input.short, 20) : name.length <= 20 ? name : null;
  if (!short) return { ok: false, message: 'Enter a short name (up to 20 characters), e.g. "Baylor".' };
  const staff = await isPlatformAdmin(deps.pool, viewer.coachId);
  const kind = (staff ? ORG_KINDS : PUBLIC_KINDS).find((k) => k === input.kind);
  if (!kind) return { ok: false, message: staff ? "Choose School, Club, League, Officials Group or Organization." : "Choose School, Club or Organization." };
  const color = ORG_COLORS.find((c) => c === input.color) ?? ORG_COLORS[0];
  const chosen = !staff ? PUBLIC_FEATURES : Array.isArray(input.features)
    ? [...new Set(input.features)].filter((f): f is FeatureKey => FEATURES.some((x) => x.key === f) && f !== "alerts")
    : [];
  // A feature that needs another comes with it (Earl, Dec 31: CourtGames turns CourtSync on), as on CourtCaptain's switch.
  const picked = [...new Set(chosen.flatMap((f) => (REQUIRES[f] ? [f, REQUIRES[f]!] : [f])))];
  if (!picked.length) return { ok: false, message: "Choose at least one thing you need." };
  if (logo) {
    if (logo.bytes.length > MAX_LOGO) return { ok: false, message: "The logo must be 512 KB or smaller." };
    if (!logoType(logo.bytes)) return { ok: false, message: "The logo must be a PNG, JPEG or WebP image." };
  }
  const on = picked.filter((f) => READY_FOR_ANY_ORG.has(f));
  const requested = picked.filter((f) => !READY_FOR_ANY_ORG.has(f));
  return withTx(deps.pool, async (q) => {
    const taken = await q.query("select 1 from organizations where lower(name) = lower($1)", [name]);
    if (taken.rowCount) return { ok: false as const, message: `There's already an organization named ${name} on CourtCaptain.` };
    const slug = await insertOrganization(q, {
      name,
      short,
      kind,
      color,
      logo: logo ? { bytes: Buffer.from(logo.bytes), type: logoType(logo.bytes) } : null,
      byName: by(viewer),
      ownerId: viewer.coachId,
      now: deps.now(),
      on,
    });
    for (const f of requested)
      await q.query("insert into org_feature_requests (org, feature, asked_by, asked_at) values ($1, $2, $3, $4)", [
        slug,
        f,
        by(viewer),
        deps.now(),
      ]);
    return { ok: true as const, slug, on, requested };
  });
}

// The new organization's rows (inside the caller's transaction, its name checked free): its address from its name
// (numbered if taken), its role types, the person registering as Owner, Admin and Director (not CourtCaptain's admins),
// and its features on.
export async function insertOrganization(
  q: Pick<PoolClient, "query">,
  o: {
    name: string;
    short: string | null;
    kind: string;
    color: string;
    logo: { bytes: Buffer; type: string | null } | null;
    byName: string;
    ownerId: string;
    now: Date;
    on: FeatureKey[];
  },
): Promise<string> {
  const base = slugFor(o.name);
  let slug = base;
  for (let n = 2; (await q.query("select 1 from organizations where slug = $1", [slug])).rowCount; n++) slug = `${base}-${n}`;
  await q.query(
    `insert into organizations (slug, name, short_name, kind, color, logo, logo_type, logo_updated_at, created_by, created_at, abbr)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [slug, o.name, o.short, o.kind, o.color, o.logo?.bytes ?? null, o.logo?.type ?? null, o.logo ? o.now : null, o.byName, o.now, abbrFor(o.short ?? o.name)],
  );
  await q.query(
    "insert into org_role_types (org, role) select $1, r from unnest(array['Request', 'Coach', 'Director', 'Admin', 'Owner']) r",
    [slug],
  );
  // CourtCaptain's admins are every organization's Owners in the background and aren't listed in its roles: one who
  // registers an organization for someone isn't made its Owner (its Owner is set on the CourtCaptain page).
  if (!(await isPlatformAdmin(q, o.ownerId)))
    await q.query(
      "select set_role($1, $2, 'Owner', true, $3), set_role($1, $2, 'Admin', true, $3), set_role($1, $2, 'Director', true, $3)",
      [o.ownerId, slug, o.byName],
    );
  for (const f of o.on)
    await q.query("insert into org_features (org, feature, source, turned_on_by, turned_on_at) values ($1, $2, 'setup', $3, $4)", [
      slug,
      f,
      o.byName,
      o.now,
    ]);
  featuresChanged();
  return slug;
}

// The Owner (or an Admin) changes the logo later.
export async function setOrgLogo(deps: Deps, viewer: SessionUser, org: string, logo: Logo): Promise<Result> {
  if (!logo) return { ok: false, message: "Choose an image." };
  if (logo.bytes.length > MAX_LOGO) return { ok: false, message: "The logo must be 512 KB or smaller." };
  const type = logoType(logo.bytes);
  if (!type) return { ok: false, message: "The logo must be a PNG, JPEG or WebP image." };
  const admin = await deps.pool.query<{ ok: boolean }>("select acts_as($1, $2, 'Admin') as ok", [viewer.coachId, org]);
  if (!admin.rows[0].ok) return { ok: false, message: "Only an Admin of this organization can change its logo." };
  await deps.pool.query("update organizations set logo = $2, logo_type = $3, logo_updated_at = $4 where slug = $1", [
    org,
    Buffer.from(logo.bytes),
    type,
    deps.now(),
  ]);
  return { ok: true };
}

// Owners (and CourtCaptain staff): fix or change the organization's name and short name. Its web address follows the
// name (east-hamilton-high-school), and everything pointing at it follows too; the old address keeps working (login link,
// bookmarks). Thunder and Scenic City keep their addresses.
export async function renameOrg(
  deps: Deps,
  viewer: SessionUser,
  org: string,
  input: { name: unknown; short: unknown },
): Promise<Result<{ slug: string }>> {
  const name = cleanOrgName(input.name, 60);
  if (!name) return { ok: false, message: "Enter the organization's name: letters, numbers and simple punctuation." };
  const short = cleanOrgName(input.short, 20);
  if (!short) return { ok: false, message: 'Enter a short name (up to 20 characters), e.g. "East Ham".' };
  return withTx(deps.pool, async (q) => {
    const o = await q.query<{ slug: string }>("select slug from organizations where slug = $1 for update", [org]);
    if (!o.rowCount) return { ok: false as const, message: "That organization no longer exists." };
    const owner = await q.query<{ ok: boolean }>("select acts_as($1, $2, 'Owner') as ok", [viewer.coachId, org]);
    if (!owner.rows[0].ok) return { ok: false as const, message: "Only an Owner of this organization can change its name." };
    const taken = await q.query("select 1 from organizations where lower(name) = lower($1) and slug <> $2", [name, org]);
    if (taken.rowCount) return { ok: false as const, message: `There's already an organization named ${name} on CourtCaptain.` };
    let slug = org;
    if (org !== "thunder" && org !== "scenic-city" && slugFor(name) !== org) {
      const base = slugFor(name);
      slug = base;
      // Free if no other organization has it now; an old address of this one can be taken back.
      for (let n = 2; ; n++) {
        const used = await q.query(
          "select 1 from organizations where slug = $1 union all select 1 from org_old_slugs where old_slug = $1 and slug <> $2",
          [slug, org],
        );
        if (!used.rowCount) break;
        slug = `${base}-${n}`;
      }
    }
    await q.query("update organizations set name = $2, short_name = $3 where slug = $1", [org, name, short]);
    // Its copy in Scenic City's lists (partners) takes the new name too, unless another partner already has it.
    await q.query(
      `update partners set name = $2 where org_slug = $1
         and not exists (select 1 from partners x where lower(x.name) = lower($2) and x.org_slug is distinct from $1)`,
      [org, name],
    );
    // A CourtSolo account's team is named for it, here and in leagues.
    await q.query(
      `with t as (update org_teams set name = $2 from organizations o where o.slug = $1 and o.kind = 'Team' and org_teams.org = $1 returning org_teams.id)
       update scenic_teams set name = $2 where org_team_id in (select id from t)`,
      [org, name],
    );
    if (slug !== org) {
      await q.query("delete from org_old_slugs where old_slug = $1", [slug]);
      await q.query("update organizations set slug = $2 where slug = $1", [org, slug]); // everything pointing at it follows
      // Its chats' keys carry the address ("east-ridge~coaches"): they follow it too.
      for (const table of ["chat_messages", "chat_reads"])
        await q.query(`update ${table} set conv = $2 || substr(conv, length($1) + 1) where org = $2 and conv like $1 || '~%'`, [
          org,
          slug,
        ]);
      await q.query("insert into org_old_slugs (old_slug, slug, changed_by, changed_at) values ($1, $2, $3, $4)", [
        org,
        slug,
        by(viewer),
        deps.now(),
      ]);
    }
    // Its teams carry its short name ("8B East Ham Harris"): renamed with it (not Thunder's, kept in its own tables).
    if (slug !== "thunder") await renameAllOrgTeams(q, slug);
    return { ok: true as const, slug };
  });
}

// An organization's address now, for an old one (null when it isn't one).
export async function renamedTo(q: Pick<Pool, "query">, oldSlug: string): Promise<string | null> {
  const r = await q.query<{ slug: string }>("select slug from org_old_slugs where old_slug = $1", [oldSlug]);
  return r.rows[0]?.slug ?? null;
}

// Admins (and CourtCaptain staff): the organization's color, one of ORG_COLORS (its tabs, header line and letter badge).
export async function setOrgColor(deps: Deps, viewer: SessionUser, org: string, color: unknown): Promise<Result> {
  if (!(ORG_COLORS as readonly unknown[]).includes(color)) return { ok: false, message: "Pick one of the colors." };
  const admin = await deps.pool.query<{ ok: boolean }>("select acts_as($1, $2, 'Admin') as ok", [viewer.coachId, org]);
  if (!admin.rows[0].ok) return { ok: false, message: "Only an Admin of this organization can change its color." };
  await deps.pool.query("update organizations set color = $2 where slug = $1", [org, color]);
  return { ok: true };
}

// A starting Abbreviation (shown before team names in leagues, "ER 5B Harris"): the initials of the name's words, or
// its first letters when it's one word; Admins change it in the gear.
export function abbrFor(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const a = words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? "ORG").slice(0, 5);
  return (a.toUpperCase() === a ? a : a[0].toUpperCase() + a.slice(1)).slice(0, 6) || "ORG";
}

// Admins (and CourtCaptain staff): the Default Alternate name (blank removes it). In leagues and events a team without an
// Alternate name of its own shows it in the organization's place ("5B Thunder Johnson"); its League names follow now.
export async function setOrgDefaultAlt(deps: Deps, viewer: SessionUser, org: string, value: unknown): Promise<Result> {
  const v = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (v && !/^[\p{L}\d][\p{L}\d .'&#,()/-]{0,29}$/u.test(v))
    return { ok: false, message: "Default Alternate name: up to 30 letters, numbers and simple punctuation." };
  const admin = await deps.pool.query<{ ok: boolean }>("select acts_as($1, $2, 'Admin') as ok", [viewer.coachId, org]);
  if (!admin.rows[0].ok) return { ok: false, message: "Only an Admin of this organization can change this." };
  return withTx(deps.pool, async (q) => {
    const r = await q.query(
      "update organizations set default_alt_name = $2, default_alt_by = $3, default_alt_at = $4 where slug = $1",
      [org, v || null, `${viewer.firstName} ${viewer.lastName}`, deps.now()],
    );
    if (!r.rowCount) return { ok: false as const, message: "That organization no longer exists." };
    if (org === "thunder") await syncThunderCopyNames(q);
    else
      await q.query(
        `update scenic_teams st set name = ${leagueNameSql("o", "t.name")}
           from org_teams t join organizations o on o.slug = t.org where st.org_team_id = t.id and t.org = $1`,
        [org],
      );
    return { ok: true as const };
  });
}

// Admins (and CourtCaptain staff): the Abbreviation, 1–6 letters or numbers.
export async function setOrgAbbr(deps: Deps, viewer: SessionUser, org: string, abbr: unknown): Promise<Result> {
  const a = typeof abbr === "string" ? abbr.trim() : "";
  if (!/^[A-Za-z0-9]{1,6}$/.test(a)) return { ok: false, message: "Abbreviation: 1 to 6 letters or numbers." };
  const admin = await deps.pool.query<{ ok: boolean }>("select acts_as($1, $2, 'Admin') as ok", [viewer.coachId, org]);
  if (!admin.rows[0].ok) return { ok: false, message: "Only an Admin of this organization can change its abbreviation." };
  await deps.pool.query("update organizations set abbr = $2 where slug = $1", [org, a]);
  // Its REC teams' names in leagues follow (the Abbreviation first; a CourtSolo team's is just its name).
  await deps.pool.query(
    `update scenic_teams st set name = ${leagueNameSql("o", "t.name")}
       from org_teams t join organizations o on o.slug = t.org where st.org_team_id = t.id and t.org = $1`,
    [org],
  );
  return { ok: true };
}
