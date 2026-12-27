import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import type { OrgSlug } from "@/lib/orgs";
import { discountSettings } from "@/lib/registration-discounts";
import DiscountsList from "./DiscountsList";

export const TIER_ADD = "discount-tier-add";
export const GROUP_ADD = "discount-group-add";

// Home → Discounts (Earl, Dec 26): the organization's team-count tiers and Discount Groups. Shown only to its Owners and
// Directors of Programs (OrgHome); every change is checked again on the server.
export default async function DiscountsCard({ org, user }: { org: OrgSlug; user: SessionUser }) {
  const s = await discountSettings(db, org);
  return <DiscountsList org={org} settings={s} viewOnly={!!user.actingBy} tierAdd={TIER_ADD} groupAdd={GROUP_ADD} />;
}
