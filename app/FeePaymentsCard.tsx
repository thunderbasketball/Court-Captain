import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { feeReport, type FeeRow } from "@/lib/fee-charges";
import OfferPayButtons from "./org/thunder/teams/[id]/OfferPayButtons";

const usd = (c: number) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;
const day = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
};
const GROUPS: { state: FeeRow["state"]; title: string; tone: string }[] = [
  { state: "failed", title: "Failed", tone: "text-red-700 dark:text-red-300" },
  { state: "late", title: "Late", tone: "text-red-700 dark:text-red-300" },
  { state: "soon", title: "Due in the next 7 days", tone: "text-zinc-700 dark:text-zinc-200" },
  { state: "delayed", title: "Delayed", tone: "text-amber-700 dark:text-amber-400" },
];

// 💳 Fee payments (Earl, Dec 22: Spring team fees on payment plans), for Thunder's Directors of Programs: Failed and Late
// payments first (most overdue first), then Due in the next 7 days, then Delayed. Each with Cash, Check and Waive for
// what's left of that player's fee. Whether a late player stays on the team is the Director's call.
export default async function FeePaymentsCard({ user }: { user: SessionUser }) {
  const rows = await feeReport({ pool: db, now: () => new Date() }, user);
  if (!rows) return <p className="text-sm text-zinc-500">Only Directors of Programs see fee payments.</p>;
  if (!rows.length) return <p className="text-sm text-zinc-500">No failed, late or upcoming payments this week.</p>;
  return (
    <div className="space-y-4">
      {GROUPS.map((g) => {
        const list = rows.filter((r) => r.state === g.state);
        if (!list.length) return null;
        return (
          <section key={g.state}>
            <h3 className={`text-sm font-bold ${g.tone}`}>
              {g.title} ({list.length})
            </h3>
            <ul className="mt-1 divide-y divide-zinc-950/5 dark:divide-white/10">
              {list.map((r) => (
                <li key={`${r.offerId}-${r.number}`} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="block font-semibold">
                      {r.player} · {r.team}
                    </span>
                    <span className="block text-zinc-600 dark:text-zinc-300">
                      Payment {r.number} of {r.of}: {usd(r.cents)}
                      {r.cardFee ? ` + ${usd(r.cardFee)} card fee` : ""} · due {day(r.dueOn)}
                      {r.delayedFrom ? ` (was ${day(r.delayedFrom)})` : ""}
                    </span>
                    {r.state === "failed" && (
                      <span className="block text-red-700 dark:text-red-300">
                        Declined {r.tries} {r.tries === 1 ? "time" : "times"}
                        {r.error ? `: ${r.error}` : ""} · {r.nextTry ? `next try ${day(r.nextTry)}` : "no more automatic tries"}
                      </span>
                    )}
                  </span>
                  <OfferPayButtons offerId={r.offerId} player={r.player} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
