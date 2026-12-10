import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { mayReftownSettings } from "@/lib/reftown";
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

// ⬇ RefTown (Earl, Dec 9: on the officials group's page, e.g. Scenic City Officials → Games to officiate): a row per
// coming Game Day of the League (`org`), each with ⬇ RefTown (its preview, Gyms and Download; app/reftown checks who may
// again); then, for whoever may change them (lib/reftown mayReftownSettings, checked again on save), each current
// League's referee assignor and 📍 RefTown gyms.
export default async function RefTownDays({ org, user, now }: { org: OrgSlug; user: SessionUser; now: Date }) {
  const [d, current] = await Promise.all([
    orgGameDays(db, org, now, true),
    db.query<{ id: string; name: string; assignor: string | null }>(
      `select id::text, name, ref_assignor as assignor from scenic_programs
        where org = $1 and kind = 'League' and ends_on >= $2::date order by starts_on, name`,
      [org, easternDate(now)],
    ),
  ]);
  const days = d?.league ? d.days.filter((x) => !x.played && x.ours.length > 0) : [];
  const may = await Promise.all(current.rows.map((l) => mayReftownSettings(db, user, l.id)));
  const leagues = user.actingBy ? [] : current.rows.filter((_, i) => may[i]);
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
