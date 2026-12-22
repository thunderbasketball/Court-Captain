"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert, useConfirm } from "@/app/client-ui";
import { recordOfferPayment } from "../actions";

const LABEL = { cash: "Cash", check: "Check", waived: "Waive" } as const;

// An accepted Spring offer with its fee still due (Earl, Dec 22): a Director of Programs records it as paid by cash or
// check, or waives it. Either way the player is on the roster. The server checks the Director again.
export default function OfferPayButtons({ offerId, player }: { offerId: string; player: string }) {
  const router = useRouter();
  const [confirm, confirmDialog] = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const record = async (method: keyof typeof LABEL) => {
    const ok = await confirm({
      title: method === "waived" ? `Waive ${player}'s fee?` : `${player} paid by ${method}?`,
      message:
        method === "waived"
          ? "What's left of the fee is waived, and the player is on the roster."
          : `What's left of the fee is recorded as paid by ${method}, and the player is on the roster.`,
      confirmLabel: method === "waived" ? "Waive" : "Mark paid",
      tone: "warning",
    });
    if (!ok) return;
    setError(null);
    start(async () => {
      const r = await recordOfferPayment(offerId, method);
      if (!r.ok) setError(r.message);
      router.refresh();
    });
  };
  return (
    <span className="flex flex-wrap items-center justify-end gap-1">
      {confirmDialog}
      {(Object.keys(LABEL) as (keyof typeof LABEL)[]).map((m) => (
        <button
          key={m}
          type="button"
          disabled={busy}
          onClick={() => record(m)}
          className="rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-zinc-950/15 dark:ring-white/20"
        >
          {LABEL[m]}
        </button>
      ))}
      {error && <Alert tone="red">{error}</Alert>}
    </span>
  );
}
