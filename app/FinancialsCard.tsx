import { Suspense } from "react";
import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { programCarts } from "@/lib/cart";
import { pendingInvoices } from "@/lib/cart-invoices";
import { financials } from "@/lib/financials";
import { programInvoices } from "@/lib/invoices";
import { stripeApi } from "@/lib/stripe/client";
import { easternDate } from "@/lib/time";
import CardPayments from "./CardPayments";
import FinancialsList from "./FinancialsList";
import ProgramInvoices from "./ProgramInvoices";
import ProgramCarts from "./cart/ProgramCarts";
import SubCard from "./SubCard";
import RegistrationsCard from "./RegistrationsCard";

const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function Tile({ value, label, tone = "" }: { value: string; label: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-zinc-50 px-3 py-2 dark:bg-white/5">
      <p className={`text-lg font-semibold tabular-nums ${tone}`}>{value}</p>
      <p className="text-xs text-zinc-500">{label}</p>
    </div>
  );
}

// Home's Financials card (lib/financials): every transaction to the organization in one place, its Owners only. Totals,
// then Transactions (each opens to its details), Registrations (every team, by program), then each program's Invoices, In carts and Refunded Registrations.
export default async function FinancialsCard({ user, org, openRegistrations = false }: { user: SessionUser; org: string; openRegistrations?: boolean }) {
  const now = new Date();
  const f = await financials({ pool: db, now: () => now, stripe: stripeApi() }, user, org);
  if (!f) return <p className="text-sm text-zinc-500">Only the organization&apos;s Owners see its financials.</p>;
  const t = f.totals;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile value={money(t.card - t.refunded)} label="collected by card (less refunds)" tone="text-emerald-700 dark:text-emerald-400" />
        <Tile value={money(t.marked)} label="marked paid (check, cash)" tone="text-emerald-700 dark:text-emerald-400" />
        <Tile value={money(t.refunded)} label="refunded" />
        <Tile value={money(t.owed)} label={t.pastDue ? `still owed · ${t.pastDue} past due` : "still owed"} tone={t.pastDue ? "text-red-600 dark:text-red-400" : ""} />
      </div>
      <SubCard title="Transactions" count={f.txns.length} open={!openRegistrations}>
        <FinancialsList txns={f.txns} />
      </SubCard>
      {/* Every registered team (pick a program, then a view): its fee, Mark paid, card payments with Refund, Transfer. */}
      <SubCard title="Registrations" open={openRegistrations}>
        <RegistrationsCard user={user} org={org} kind="teams" />
      </SubCard>
      {f.programs.map((p) => (
        <Suspense key={p.id} fallback={<p className="px-1 text-xs text-zinc-500">Loading invoices…</p>}>
          <ProgramMoney user={user} programId={p.id} label={f.programs.length > 1 ? ` · ${p.name}` : ""} />
        </Suspense>
      ))}
    </div>
  );
}

// A program's Invoices, In carts and Refunded Registrations (its invoices take a moment to build: shown when ready).
async function ProgramMoney({ user, programId, label }: { user: SessionUser; programId: string; label: string }) {
  const now = new Date();
  const deps = { pool: db, now: () => now, stripe: stripeApi() };
  const today = easternDate(now);
  const [inv, pending, carts] = await Promise.all([
    programInvoices(db, user, programId),
    pendingInvoices(deps, user, { programId }),
    programCarts(db, user, programId, now),
  ]);
  const pastDue = inv?.invoices.filter((i) => i.dueCents > 0 && i.dueOn && i.dueOn < today).length ?? 0;
  return (
    <div className="space-y-3">
      {inv && (
        <SubCard title={`Invoices${label}`} count={pastDue ? `${pastDue} past due` : inv.invoices.length + pending.length} alert={pastDue > 0}>
          <ProgramInvoices invoices={inv.invoices} pending={pending} others={inv.others} today={today} canAct={!user.actingBy} />
        </SubCard>
      )}
      {carts && carts.length > 0 && (
        <SubCard title={`In carts${label}`} count={carts.length} warn>
          <ProgramCarts items={carts} canAct={!user.actingBy} />
        </SubCard>
      )}
      <CardPayments user={user} programId={programId} />
    </div>
  );
}
