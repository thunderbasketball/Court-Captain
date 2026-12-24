import type { SessionUser } from "./auth/service";
import { hasFeature } from "./features";
import { isOrgAdmin } from "./org-admin";
import { isOrgSlug, type OrgSlug } from "./orgs";
import type { Queryable } from "./sql";
import { SIZES } from "./uniform-fields";

// CourtUniforms' settings (Earl, Dec 24, 2026), one per organization, set by its Owners and Admins in the gear → Feature
// Settings → CourtUniforms: the New uniform design date (a player whose last order is before it, or who never ordered, is
// asked to order), the Uniform fee (its own card payment, coming in a later step), and the sizes offered.

export type UniformSettings = { designDate: string | null; feeCents: number | null; sizes: string[]; setBy: string | null; setAt: Date | null };
type Result = { ok: true } | { ok: false; message: string };

export async function uniformSettings(q: Pick<Queryable, "query">, org: OrgSlug): Promise<UniformSettings> {
  const r = await q.query<{ design_date: string | null; fee_cents: number | null; sizes: string[]; set_by: string; set_at: Date }>(
    "select to_char(design_date, 'YYYY-MM-DD') as design_date, fee_cents, sizes, set_by, set_at from uniform_settings where org = $1",
    [org],
  );
  const s = r.rows[0];
  return s
    ? { designDate: s.design_date, feeCents: s.fee_cents, sizes: s.sizes, setBy: s.set_by, setAt: s.set_at }
    : { designDate: null, feeCents: null, sizes: [...SIZES], setBy: null, setAt: null };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function saveUniformSettings(
  deps: { pool: Pick<Queryable, "query">; now: () => Date },
  viewer: SessionUser,
  orgIn: unknown,
  input: { designDate?: unknown; fee?: unknown; sizes?: unknown },
): Promise<Result> {
  if (!isOrgSlug(orgIn)) return { ok: false, message: "Pick an organization." };
  const org = orgIn;
  if (viewer.actingBy || !(await isOrgAdmin(deps.pool, viewer.coachId, org))) return { ok: false, message: "Only the organization's Owners and Admins can change this." };
  if (!(await hasFeature(deps.pool, org, "uniforms"))) return { ok: false, message: "Your organization doesn't have CourtUniforms. Ask CourtCaptain to add it." };

  const rawDate = typeof input.designDate === "string" ? input.designDate.trim() : "";
  let designDate: string | null = null;
  if (rawDate) {
    const d = new Date(`${rawDate}T12:00:00Z`);
    if (!DATE.test(rawDate) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== rawDate) return { ok: false, message: "Enter the design date as a real date." };
    if (rawDate < "2000-01-01" || rawDate > "2100-12-31") return { ok: false, message: "Enter a design date between 2000 and 2100." };
    designDate = rawDate;
  }

  const rawFee = typeof input.fee === "string" ? input.fee.trim().replace(/^\$/, "") : typeof input.fee === "number" ? String(input.fee) : "";
  let feeCents: number | null = null;
  if (rawFee) {
    if (!/^\d{1,4}(\.\d{1,2})?$/.test(rawFee)) return { ok: false, message: "Enter the uniform fee in dollars, like 65 or 65.50." };
    feeCents = Math.round(Number(rawFee) * 100);
    if (feeCents > 100000) return { ok: false, message: "The uniform fee can be up to $1,000." };
  }

  if (!Array.isArray(input.sizes)) return { ok: false, message: "Pick the sizes you offer." };
  const picked = new Set(input.sizes.filter((x): x is string => typeof x === "string"));
  const sizes = SIZES.filter((s) => picked.has(s)); // in the usual order; anything else is dropped
  if (!sizes.length) return { ok: false, message: "Pick at least one size." };

  await deps.pool.query(
    `insert into uniform_settings (org, design_date, fee_cents, sizes, set_by, set_at) values ($1, $2, $3, $4, $5, $6)
     on conflict (org) do update set design_date = $2, fee_cents = $3, sizes = $4, set_by = $5, set_at = $6`,
    [org, designDate, feeCents, sizes, `${viewer.firstName} ${viewer.lastName}`, deps.now()],
  );
  return { ok: true };
}
