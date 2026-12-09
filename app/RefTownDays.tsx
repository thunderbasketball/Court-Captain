import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { orgHasArea } from "@/lib/org-admin";
import type { OrgSlug } from "@/lib/orgs";
import { orgGameDays } from "@/lib/org-game-days";
import { easternDate } from "@/lib/time";
import RefTownButton from "./RefTownButton";
import SubCard from "./SubCard";
import { RefAssignorEditor, RefTownNamesEditor } from "./org/scenic-city/programs/ProgramTools";

const dayLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

const btn =
  "rounded-full bg-white px-3 py-1 text-xs font-semibold text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:bg-zinc-900 dark:text-blue-400";

// ⬇ RefTown (Earl, Dec 9: everything RefTown with the League's officials, in Members): a row per coming Game Day of the
// League's own, each with ⬇ RefTown (its preview, Gyms and Download; app/reftown checks who may again); then, for its
// Directors of Events, each current League's referee assignor and 📍 RefTown gyms (moved from the League's gear →
// Officials; lib/reftown checks again).
export default async function RefTownDays({ org, user, now }: { org: OrgSlug; user: SessionUser; now: Date }) {
  const [d, manage] = await Promise.all([orgGameDays(db, org, now, true), orgHasArea(db, user.coachId, org, "programs")]);
  const days = d?.league ? d.days.filter((x) => !x.played && x.ours.length > 0) : [];
  const leagues = manage
    ? (
        await db.query<{ id: string; name: string; assignor: string | null }>(
          `select id::text, name, ref_assignor as assignor from scenic_programs
            where org = $1 and kind = 'League' and ends_on >= $2::date order by starts_on, name`,
          [org, easternDate(now)],
        )
      ).rows
    : [];
  return (
    <div className="space-y-3">
      {days.length ? (
        <ul className="divide-y divide-zinc-100 dark:divide-white/5">
          {days.map((x) => (
            <li key={x.day} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="font-semibold">{dayLabel(x.day)}</span>
                <span className="ml-2 text-xs text-zinc-500">{x.ours.length} games</span>
              </span>
              <RefTownButton org={org} day={x.day} className={btn} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-500">No coming Game Days to export.</p>
      )}
      {leagues.map((l) => (
        <SubCard key={l.id} title={leagues.length > 1 ? `RefTown settings · ${l.name}` : "RefTown settings"} alert={!l.assignor}>
          <div className="space-y-2">
            <SubCard title="Referee assignor" count={l.assignor ?? "not set"} alert={!l.assignor}>
              <p className="mb-2 text-xs text-zinc-500">The name on every game in the RefTown file.</p>
              <RefAssignorEditor id={l.id} name={l.assignor} />
            </SubCard>
            <SubCard title="📍 RefTown gyms">
              <p className="mb-2 text-xs text-zinc-500">Each court&apos;s RefTown names, and whether it&apos;s in RefTown.</p>
              <RefTownNamesEditor id={l.id} />
            </SubCard>
          </div>
        </SubCard>
      ))}
    </div>
  );
}
