import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { myAvailability } from "@/lib/official-availability";
import { myBadges } from "@/lib/officials";
import { easternDate } from "@/lib/time";
import { OfficialBadges } from "../officials/OfficialForms";
import AvailabilityCard from "./AvailabilityCard";

// The Availability card on an officials group's Home, for its referees: their badges first (Inactive, and the seasons
// they officiate), then each Game Day's hours (lib/official-availability).
export default async function MyAvailabilityCard({ user, org }: { user: SessionUser; org: string }) {
  const now = new Date();
  const [days, badges] = await Promise.all([myAvailability(db, user, org, now), myBadges(db, user.coachId, org)]);
  if (!days || !badges) return null;
  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-zinc-50 px-3 py-2.5 dark:bg-white/5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold">Seasons I officiate</span>
          {user.actingBy ? (
            <span className="text-xs text-zinc-500">{badges.inactive ? "Inactive" : badges.seasons.join(", ") || "None marked"}</span>
          ) : (
            <OfficialBadges org={org} coachId={user.coachId} name="You" inactive={badges.inactive} seasons={badges.seasons} />
          )}
        </div>
        <p className="mt-1 text-xs text-zinc-500">You&apos;re put on games only when Inactive is off and that season is green.</p>
      </div>
      <AvailabilityCard org={org} days={days} canEdit={!user.actingBy} today={easternDate(now)} />
    </div>
  );
}
