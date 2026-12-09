// At a Glance for an Owner or Admin (D, See it as Owner/Admin; Earl, Dec 8): what the app's Home card holds for the
// League: invoices past due (Owners), the numbers (visits, teams, players; Admins) and the schedule analysis. Built on the
// server with the same rules as Home (each part checks the person's role again).
import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { pastDueInvoices } from "@/lib/invoices";
import { isOrgAdmin, isOrgOwner, orgHasArea } from "@/lib/org-admin";
import { orgMetrics } from "@/lib/org-metrics";
import { scheduleAnalysis } from "@/lib/scenic-analysis";
import { OrgMetricsWithVisits } from "../../../OrgMetrics";
import PastDueNotice from "../../../PastDueNotice";
import { ScheduleAnalysis } from "../../../org/scenic-city/ScheduleAnalysis";

// `viewing`: the organization picked in See it as (Earl, Dec 9). A hosting site: just its heading (its 🏟️ Game Days and the
// League's teams sit below); the League: its summary, for an Owner or Admin, or a Director's Scheduling part.
export default async function OwnerGlance({
  user,
  org,
  viewing,
}: {
  user: SessionUser;
  org: "scenic-city";
  viewing: { slug: string; name: string };
}) {
  if (viewing.slug !== org)
    return (
      <section className="space-y-1">
        <h3 className="px-1 text-xl font-black tracking-tight">
          👋 At a Glance{" "}
          <span className="text-sm font-medium text-zinc-500">
            · {viewing.name}
          </span>
        </h3>
        <p className="px-1 text-sm text-zinc-500">
          Your gyms&apos; 🏟️ Game Days and the League&apos;s teams are below.
        </p>
      </section>
    );
  const now = new Date();
  const deps = { pool: db, now: () => now };
  const [owner, admin, scheduling] = await Promise.all([
    isOrgOwner(db, user.coachId, org),
    isOrgAdmin(db, user.coachId, org),
    orgHasArea(db, user.coachId, org, "scheduling"),
  ]);
  const [pastDue, metrics, days] = await Promise.all([
    owner ? pastDueInvoices(db, user, org, now) : [],
    admin ? orgMetrics(deps, user, org) : null,
    owner || admin || scheduling ? scheduleAnalysis(deps, user) : null,
  ]);
  // The warnings on the closed card: every coming Game Day's (as each day's badge counts them).
  const notes = (days ?? [])
    .filter((d) => !d.played)
    .flatMap((d) => [...d.notes, ...d.levels.flatMap((l) => l.notes)]);
  const red = notes.filter((n) => n.tone === "red").length;
  const amber = notes.filter((n) => n.tone === "amber").length;
  return (
    <section className="space-y-3">
      <h3 className="px-1 text-xl font-black tracking-tight">
        👋 At a Glance{" "}
        <span className="text-sm font-medium text-zinc-500">· the League</span>
      </h3>
      {pastDue.length > 0 && <PastDueNotice list={pastDue} mine={false} />}
      {metrics && (
        <OrgMetricsWithVisits
          user={user}
          org={org}
          m={metrics}
          base={`/org/${org}`}
          thunder={false}
          now={now}
          roster
          canAct={!user.actingBy}
        />
      )}
      {/* A hosting site's Owner or Admin (not the League's): only their 🏟️ Game Days, below. */}
      {!owner && !admin && !days && (
        <p className="px-1 text-sm text-zinc-500">
          Your areas&apos; tools are in the menu: tap ☰.
        </p>
      )}
      {days && (
        <>
          {/* Schedule analysis: one collapsed card with just its warnings; opened, only the next Game Day shows REC and COMP. */}
          <details className="group overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <span className="font-bold">📅 Schedule analysis</span>
              <span className="flex shrink-0 items-center gap-1 text-xs font-semibold">
                {red > 0 && (
                  <span className="rounded-full bg-red-600 px-2 py-0.5 text-white">
                    {red}
                  </span>
                )}
                {amber > 0 && (
                  <span className="rounded-full bg-amber-500 px-2 py-0.5 text-white">
                    {amber}
                  </span>
                )}
                {!red && !amber && (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-white">
                    OK
                  </span>
                )}
                <span className="ml-1 text-xl leading-none text-zinc-400 transition group-open:rotate-90">
                  ›
                </span>
              </span>
            </summary>
            <div className="border-t border-zinc-100 p-3 dark:border-white/5">
              {days?.length ? (
                <ScheduleAnalysis days={days} compact />
              ) : (
                <p className="text-sm text-zinc-500">No upcoming Game Days.</p>
              )}
            </div>
          </details>
        </>
      )}
    </section>
  );
}
