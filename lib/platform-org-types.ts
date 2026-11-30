// Org types and their features (SPEC.md section 14), for the CourtCaptain page: each type of organization (School, Club,
// League, Officials Group, Organization, Team), what it starts with, and which features its organizations have; and each
// feature, what it turns on and which organizations have it. CourtCaptain staff only.
import type { SessionUser } from "./auth/service";
import { FEATURES, GIVES, isAlways, isFeatureKey, isFree, type FeatureKey } from "./features";
import { KIND_LABEL, KIND_PRESET, ORG_KINDS } from "./org-signup";
import { isPlatformAdmin } from "./platform";
import type { Queryable } from "./sql";

export const TYPES = [...ORG_KINDS, "Team"] as const;
export type OrgType = (typeof TYPES)[number];
const LABEL: Record<OrgType, string> = { ...KIND_LABEL, Team: "Stand-alone team" };

export type TypeOrg = { slug: string; name: string; features: FeatureKey[] };
export type TypeRow = { kind: OrgType; label: string; starts: FeatureKey[]; orgs: TypeOrg[] };
export type FeatureRow = { key: FeatureKey; name: string; about: string; price: "Every org" | "Free" | "Paid"; turnsOn: string[]; byKind: Partial<Record<OrgType, string[]>> };
export type OrgTypeMap = { types: TypeRow[]; features: FeatureRow[] };

// What an organization of this type has without asking: the always-on features (an Officials Group: only Alerts), and its
// type's preset.
export const startsWith = (kind: OrgType): FeatureKey[] => {
  const always = FEATURES.filter(isAlways).map((f) => f.key).filter((k) => kind !== "Officials" || k === "alerts");
  const preset = kind === "Team" ? [] : (KIND_PRESET[kind] ?? []);
  return [...new Set<FeatureKey>([...always, ...preset])];
};

export async function orgTypeMap(q: Pick<Queryable, "query">, viewer: SessionUser): Promise<OrgTypeMap | null> {
  if (!(await isPlatformAdmin(q, viewer.coachId))) return null;
  const r = await q.query<{ slug: string; name: string; kind: string; features: (string | null)[] }>(
    `select o.slug, o.name, o.kind, array_agg(f.feature) as features
       from organizations o left join org_features f on f.org = o.slug group by o.slug, o.name, o.kind order by lower(o.name)`,
  );
  const types: TypeRow[] = TYPES.map((kind) => ({ kind, label: LABEL[kind], starts: startsWith(kind), orgs: [] }));
  for (const o of r.rows) {
    const t = types.find((x) => x.kind === o.kind) ?? types.find((x) => x.kind === "Organization")!;
    const has = new Set<FeatureKey>([...startsWith(t.kind).filter((k) => FEATURES.find((f) => f.key === k && isAlways(f))), ...o.features.filter(isFeatureKey)]);
    t.orgs.push({ slug: o.slug, name: o.name, features: FEATURES.map((f) => f.key).filter((k) => has.has(k)) });
  }
  const features: FeatureRow[] = FEATURES.map((f) => {
    const byKind: FeatureRow["byKind"] = {};
    for (const t of types) {
      const names = t.orgs.filter((o) => o.features.includes(f.key)).map((o) => o.name);
      if (names.length) byKind[t.kind] = names;
    }
    const turnsOn: string[] = [...GIVES[f.key]];
    if (f.key === "court-sync") turnsOn.push("hosting-partners (with CourtEvents)", "hosting-available (Host)", "officials' games (with CourtOfficials)");
    return { key: f.key, name: f.name, about: f.about, price: isAlways(f) ? "Every org" : isFree(f) ? "Free" : "Paid", turnsOn, byKind };
  });
  return { types, features };
}
