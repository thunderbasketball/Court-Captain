"use client";

import { useState } from "react";
import { TXN_KINDS, type Txn, type TxnKind } from "@/lib/financials-kinds";

const money = (c: number) => `${c < 0 ? "−" : ""}$${(Math.abs(c) / 100).toFixed(2)}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const TONE: Record<TxnKind, string> = {
  card: "text-emerald-700 dark:text-emerald-400",
  marked: "text-emerald-700 dark:text-emerald-400",
  "transfer-paid": "text-emerald-700 dark:text-emerald-400",
  refund: "text-amber-700 dark:text-amber-300",
  requested: "text-zinc-500",
  transfer: "text-zinc-500",
};
const chip = (on: boolean) =>
  `rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${
    on ? "bg-scenic-navy text-white ring-scenic-navy dark:bg-white dark:text-scenic-navy" : "text-zinc-600 ring-zinc-950/15 dark:text-zinc-300 dark:ring-white/20"
  }`;
const isBad = (s: string) => s.startsWith("Paid, but") || s === "Unpaid";

// Every transaction, newest first: tap one to see its details. Filter by kind, or search a team, organization or person.
export default function FinancialsList({ txns }: { txns: Txn[] }) {
  const [kind, setKind] = useState<TxnKind | null>(null);
  const [find, setFind] = useState("");
  if (!txns.length) return <p className="text-sm text-zinc-500">No transactions yet.</p>;
  const kinds = (Object.keys(TXN_KINDS) as TxnKind[]).filter((k) => txns.some((t) => t.kind === k));
  const f = find.trim().toLowerCase();
  const shown = txns.filter(
    (t) => (!kind || t.kind === kind) && (!f || [t.title, t.by, t.program, ...t.details.map((d) => `${d.label} ${d.value}`)].join(" ").toLowerCase().includes(f)),
  );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={chip(!kind)} onClick={() => setKind(null)}>
          All ({txns.length})
        </button>
        {kinds.map((k) => (
          <button key={k} type="button" className={chip(kind === k)} onClick={() => setKind(kind === k ? null : k)}>
            {TXN_KINDS[k]} ({txns.filter((t) => t.kind === k).length})
          </button>
        ))}
      </div>
      <input
        type="search"
        value={find}
        onChange={(e) => setFind(e.target.value)}
        placeholder="Search a team, organization or person"
        className="w-full rounded-lg px-3 py-2 text-sm ring-1 ring-zinc-950/15 dark:bg-zinc-900 dark:ring-white/20"
      />
      <ul className="divide-y divide-zinc-100 dark:divide-white/5">
        {shown.map((t) => (
          <li key={t.key}>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{t.title}</span>
                  <span className="block text-xs text-zinc-500">
                    {TXN_KINDS[t.kind]} · {when(t.at)} · {t.by}
                  </span>
                  {t.status && (
                    <span className={`block text-xs font-medium ${isBad(t.status) ? "text-red-600 dark:text-red-400" : "text-zinc-600 dark:text-zinc-300"}`}>{t.status}</span>
                  )}
                </span>
                <span className={`shrink-0 font-semibold tabular-nums ${TONE[t.kind]}`}>{money(t.cents)}</span>
              </summary>
              <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl bg-zinc-50 p-3 text-xs dark:bg-white/5">
                <dt className="text-zinc-500">Program</dt>
                <dd>{t.program}</dd>
                {t.details.map((d, i) => (
                  <div key={i} className="contents">
                    <dt className="text-zinc-500">{d.label}</dt>
                    <dd className="break-words">{d.value}</dd>
                  </div>
                ))}
                {t.link && (
                  <>
                    <dt className="text-zinc-500">Stripe</dt>
                    <dd>
                      <a href={t.link} target="_blank" rel="noreferrer" className="text-blue-700 underline dark:text-blue-300">
                        Open in Stripe
                      </a>
                    </dd>
                  </>
                )}
              </dl>
            </details>
          </li>
        ))}
        {!shown.length && <li className="py-2 text-sm text-zinc-500">Nothing matches.</li>}
      </ul>
    </div>
  );
}
