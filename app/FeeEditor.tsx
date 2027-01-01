"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { FeeEntry } from "@/lib/registration-fees";
import { TZ } from "@/lib/time";
import { applyFeeEntryAction } from "./registration-fee-actions";

// A Winter player's fees (Jan 1, 2027: TeamSnap retired; Earl: "apply payment or apply discount ... there needs to be a
// save there, and that save is what triggers the actual action"). Apply payment or Apply discount opens the form in
// place; Save applies it. Each one is listed below with who and when. Who may is checked on the server.
const money = (v: string | null) => `$${Number(v ?? 0).toFixed(2)}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default function FeeEditor({ id, owes, history }: { id: string; owes: string | null; history: FeeEntry[] }) {
  const router = useRouter();
  const [kind, setKind] = useState<"payment" | "discount" | "fee" | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const owed = Number(owes ?? 0);
  async function save() {
    if (!kind) return;
    setBusy(true);
    setError(null);
    const r = await applyFeeEntryAction(id, kind, amount, note);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setKind(null);
    setAmount("");
    setNote("");
    router.refresh();
  }
  const input = "mt-0.5 w-full rounded-lg bg-white px-2 py-1.5 text-sm ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/15";
  const pick = (k: "payment" | "discount" | "fee") => {
    setKind(kind === k ? null : k);
    setError(null);
  };
  return (
    <div className="mt-1 space-y-2">
      <div className="flex flex-wrap gap-2">
        {owed > 0 && (
          <>
          <button
            type="button"
            onClick={() => pick("payment")}
            aria-pressed={kind === "payment"}
            className={`min-h-9 rounded-lg px-3 text-sm font-semibold ring-1 ${
              kind === "payment" ? "bg-green-600 text-white ring-green-600" : "text-green-700 ring-green-600/40 dark:text-green-400"
            }`}
          >
            Apply payment
          </button>
          <button
            type="button"
            onClick={() => pick("discount")}
            aria-pressed={kind === "discount"}
            className={`min-h-9 rounded-lg px-3 text-sm font-semibold ring-1 ${
              kind === "discount" ? "bg-thunder-blue text-white ring-thunder-blue" : "text-thunder-blue ring-thunder-blue/40 dark:text-blue-400"
            }`}
          >
            Apply discount
          </button>
          </>
        )}
        {/* Add fee (Earl, Jan 1): adds to what they owe, e.g. a late or tournament fee; even when they owe nothing. */}
        <button
          type="button"
          onClick={() => pick("fee")}
          aria-pressed={kind === "fee"}
          className={`min-h-9 rounded-lg px-3 text-sm font-semibold ring-1 ${
            kind === "fee" ? "bg-amber-500 text-white ring-amber-500" : "text-amber-700 ring-amber-500/50 dark:text-amber-300"
          }`}
        >
          Add fee
        </button>
      </div>
      {kind && (
        <div className="space-y-2 rounded-xl bg-zinc-50 p-3 ring-1 ring-zinc-950/10 dark:bg-white/5 dark:ring-white/10">
          <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
            {kind === "payment" ? `Payment received ($, up to ${money(owes)})` : kind === "discount" ? `Discount ($, up to ${money(owes)})` : "Fee to add ($)"}
            <input inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} className={input} />
          </label>
          <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-300">
            {kind === "fee" ? "What it's for" : "Note (optional)"}
            <input
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              placeholder={kind === "payment" ? "e.g. Cash at practice, or Paid in TeamSnap" : kind === "fee" ? "e.g. Late fee, or Tournament fee" : "e.g. Sibling discount"}
              className={input}
            />
          </label>
          {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || !amount.trim() || (kind === "fee" && !note.trim())}
              onClick={save}
              className="min-h-10 rounded-lg bg-thunder-blue px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setKind(null)}
              className="min-h-10 rounded-lg px-3 text-sm font-medium text-zinc-600 ring-1 ring-zinc-950/10 dark:text-zinc-300 dark:ring-white/15"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {history.length > 0 && (
        // What happened, newest first (Earl, Jan 1: "a little clearer"): what it was and the amount (a fee adds, a
        // payment or discount takes off), what they owed after, then the note, who and when.
        <div className="max-w-sm">
          <p className="mb-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">What happened</p>
          <ul className="divide-y divide-zinc-100 rounded-xl ring-1 ring-zinc-950/10 dark:divide-white/5 dark:ring-white/10">
            {history.map((h, i) => {
              const look =
                h.kind === "payment"
                  ? { name: "Payment", sign: "−", cls: "text-green-700 dark:text-green-400" }
                  : h.kind === "discount"
                    ? { name: "Discount", sign: "−", cls: "text-thunder-blue dark:text-blue-400" }
                    : h.kind === "fee"
                      ? { name: "Fee added", sign: "+", cls: "text-amber-700 dark:text-amber-300" }
                      : { name: "Fees changed", sign: "", cls: "text-zinc-700 dark:text-zinc-200" };
              return (
                <li key={i} className="px-3 py-2">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className={`font-semibold ${look.cls}`}>
                      {look.name}
                      {h.amount && ` ${look.sign}${money(h.amount)}`}
                    </span>
                    {h.owesAfter != null && <span className="text-xs text-zinc-500 tabular-nums">owes {money(h.owesAfter)}</span>}
                  </div>
                  {h.note && <p className="text-sm text-zinc-700 dark:text-zinc-200">{h.note}</p>}
                  <p className="text-xs text-zinc-500">
                    {h.by} · {when(h.at)}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
