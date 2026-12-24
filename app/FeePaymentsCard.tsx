import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { feeReport, type FeeRow } from "@/lib/fee-charges";
import { groupPaid, paidPayments, type PaidPayment } from "@/lib/fee-refunds";
import { isOrgOwner } from "@/lib/org-admin";
import { TZ } from "@/lib/time";
import FeeRefundForm from "./FeeRefundForm";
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
  const [report, paid, owner] = await Promise.all([
    feeReport({ pool: db, now: () => new Date() }, user),
    paidPayments(db, user),
    isOrgOwner(db, user.coachId, "thunder"),
  ]);
  if (!report && !paid) return <p className="text-sm text-zinc-500">Only Directors of Programs and Owners see fee payments.</p>;
  const rows = report ?? [];
  return (
    <div className="space-y-4">
      {report && !rows.length && <p className="text-sm text-zinc-500">No failed, late or upcoming payments this week.</p>}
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
      {paid && paid.length > 0 && <PaidList list={paid} canRefund={owner && !user.actingBy} />}
    </div>
  );
}

const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: TZ });
const HOW: Record<PaidPayment["method"], string> = { card: "card", cash: "cash", check: "check" };

// Paid (Earl, Dec 24): each player's fee payments on a team together, newest first, with their refunds; one Refund for
// the player's fee (all its payments, less the kept fees), for Owners.
export function PaidList({ list, canRefund, title = "Paid" }: { list: PaidPayment[]; canRefund: boolean; title?: string }) {
  const groups = groupPaid(list);
  return (
    <section>
      <h3 className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
        {title} ({groups.length})
      </h3>
      <ul className="mt-1 divide-y divide-zinc-950/5 dark:divide-white/10">
        {groups.map((g) => (
          <li key={g.offerId} className="py-2 text-sm">
            <span className="block font-semibold">
              {g.player} · {g.team}
            </span>
            <span className="block text-zinc-600 dark:text-zinc-300">
              Paid {usd(g.paidCents)}
              {g.cardFee ? ` + ${usd(g.cardFee)} card fees` : ""}
              {g.refundedCents ? ` · refunded ${usd(g.refundedCents)}` : ""}
              {!g.onTeam ? " · off the team" : ""}
            </span>
            <ul className="mt-1 space-y-0.5 border-l-2 border-zinc-200 pl-2 text-xs text-zinc-600 dark:border-white/10 dark:text-zinc-300">
              {[...g.payments].reverse().map((p) => (
                <li key={p.id}>
                  {p.of === 1 ? "In full" : `Payment ${p.number} of ${p.of}`}: {usd(p.cents)}
                  {p.cardFee ? ` + ${usd(p.cardFee)} card fee` : ""} · {p.method === "card" ? (p.card ?? "card") : HOW[p.method]} · {when(p.paidAt)}
                  {p.method !== "card" ? ` · recorded by ${p.by}` : ""}
                  {p.refunds.map((r, i) => (
                    <span key={i} className="block text-amber-700 dark:text-amber-400">
                      Refunded {usd(r.cents)} {r.method === "card" ? "to the card" : `in ${r.method}`} by {r.by}, {when(r.at)}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
            {canRefund && (
              <div className="mt-1">
                <FeeRefundForm
                  offerId={g.offerId}
                  left={g.leftCents}
                  admin={g.adminCents}
                  cardFee={g.cardFee}
                  methods={g.methods}
                  player={g.player}
                  team={g.team}
                  onTeam={g.onTeam}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
