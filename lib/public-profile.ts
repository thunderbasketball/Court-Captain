// An organization's public page details (Public page step 2; Earl, Dec 27; migration 305): a tagline, About and
// links, set by its Owners and Admins in Organization settings → Public page. Shown on the public page in step 2.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import type { Queryable } from "./sql";

type Deps = { pool: Pool; now: () => Date };

export const LINK_KINDS = ["website", "facebook", "instagram", "x", "youtube", "email"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
export const LINK_LABELS: Record<LinkKind, string> = {
  website: "Website",
  facebook: "Facebook",
  instagram: "Instagram",
  x: "X",
  youtube: "YouTube",
  email: "Email",
};
export const TAGLINE_MAX = 80;
export const ABOUT_MAX = 1500;

export type PublicProfile = {
  tagline: string;
  about: string;
  links: Partial<Record<LinkKind, string>>;
  updatedBy: string | null;
  updatedAt: Date | null;
};

const EMPTY: PublicProfile = { tagline: "", about: "", links: {}, updatedBy: null, updatedAt: null };
const FORMULA = /^[=+\-@]/;

export async function getPublicProfile(q: Pick<Queryable, "query">, org: string): Promise<PublicProfile> {
  const r = await q.query<{ tagline: string | null; about: string | null; links: Record<string, unknown>; updated_by: string; updated_at: Date }>(
    "select tagline, about, links, updated_by, updated_at from org_public_profile where org = $1",
    [org],
  );
  const row = r.rows[0];
  if (!row) return EMPTY;
  const links: PublicProfile["links"] = {};
  for (const k of LINK_KINDS) if (typeof row.links?.[k] === "string") links[k] = row.links[k] as string;
  return { tagline: row.tagline ?? "", about: row.about ?? "", links, updatedBy: row.updated_by, updatedAt: row.updated_at };
}

// One link, checked: a real https web address (the site for Facebook, Instagram, X and YouTube), or an email.
const SITES: Partial<Record<LinkKind, RegExp>> = {
  facebook: /(^|\.)(facebook\.com|fb\.com|fb\.me)$/,
  instagram: /(^|\.)instagram\.com$/,
  x: /(^|\.)(x\.com|twitter\.com)$/,
  youtube: /(^|\.)(youtube\.com|youtu\.be)$/,
};
export function cleanLink(kind: LinkKind, value: unknown): { value: string } | { error: string } {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v) return { value: "" };
  const label = LINK_LABELS[kind];
  if (v.length > 300) return { error: `${label}: 300 characters at most.` };
  if (FORMULA.test(v)) return { error: `${label} can't start with = + - or @.` };
  if (kind === "email") {
    if (!/^[^\s@<>"]+@[^\s@<>"]+\.[A-Za-z]{2,}$/.test(v)) return { error: "Email: enter an email address, like info@club.org." };
    return { value: v.toLowerCase() };
  }
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
  } catch {
    return { error: `${label}: enter a web address, like https://example.org.` };
  }
  if (url.protocol === "http:") url.protocol = "https:";
  if (url.protocol !== "https:" || !url.hostname.includes(".") || url.username || url.password) return { error: `${label}: enter a web address, like https://example.org.` };
  const site = SITES[kind];
  if (site && !site.test(url.hostname.toLowerCase())) return { error: `${label}: use a ${label} address.` };
  return { value: url.toString() };
}

const cleanText = (v: unknown, max: number, label: string, oneLine: boolean): { value: string } | { error: string } => {
  let s = typeof v === "string" ? v.replace(/\r\n?/g, "\n") : "";
  s = oneLine ? s.replace(/\s+/g, " ").trim() : s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (s.length > max) return { error: `${label}: ${max} characters at most.` };
  if (FORMULA.test(s)) return { error: `${label} can't start with = + - or @.` };
  return { value: s };
};

// Owners and Admins only (checked here); who saved it and when are kept.
export async function savePublicProfile(
  deps: Deps,
  viewer: SessionUser,
  org: string,
  input: { tagline?: unknown; about?: unknown; links?: unknown },
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (typeof org !== "string" || !/^[a-z0-9-]{1,60}$/.test(org)) return { ok: false, message: "Pick an organization." };
  const admin = await deps.pool.query<{ ok: boolean }>("select acts_as($1, $2, 'Admin') as ok", [viewer.coachId, org]);
  if (!admin.rows[0]?.ok) return { ok: false, message: "Only an Owner or Admin of this organization can change its public page." };
  const tagline = cleanText(input.tagline, TAGLINE_MAX, "Tagline", true);
  if ("error" in tagline) return { ok: false, message: tagline.error };
  const about = cleanText(input.about, ABOUT_MAX, "About", false);
  if ("error" in about) return { ok: false, message: about.error };
  const raw = input.links && typeof input.links === "object" ? (input.links as Record<string, unknown>) : {};
  const links: Partial<Record<LinkKind, string>> = {};
  for (const k of LINK_KINDS) {
    const c = cleanLink(k, raw[k]);
    if ("error" in c) return { ok: false, message: c.error };
    if (c.value) links[k] = c.value;
  }
  await deps.pool.query(
    `insert into org_public_profile (org, tagline, about, links, updated_by, updated_at)
     values ($1, nullif($2, ''), nullif($3, ''), $4, $5, $6)
     on conflict (org) do update set tagline = excluded.tagline, about = excluded.about, links = excluded.links,
       updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    [org, tagline.value, about.value, JSON.stringify(links), `${viewer.firstName} ${viewer.lastName}`.trim(), deps.now()],
  );
  return { ok: true };
}
