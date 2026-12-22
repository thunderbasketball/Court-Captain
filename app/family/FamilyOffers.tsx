"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { FamilyOffer } from "@/lib/roster-offers";
import { Alert, useConfirm } from "../client-ui";
import { primaryBtn } from "../ui";
import { answerMyOffer } from "./actions";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const LABEL: Record<FamilyOffer["status"], string> = {
  offered: "Waiting for your answer",
  accepted: "Accepted · payment due",
  declined: "Declined",
  expired: "Expired",
  withdrawn: "Withdrawn",
  closed: "Closed: two teams accepted",
};

// 🏀 Team offers (Earl, Dec 22: Spring rosters), at the top of 👪 My family: each team that offered one of the parent's
// players a spot, with its level, fee, Head Coach and practice gyms, open 4 days. Accept or Decline: the first answer
// from either parent counts. Accepted: pay to finish joining (paying comes next). The server checks it all again.
export default function FamilyOffers({ offers }: { offers: FamilyOffer[] }) {
  if (!offers.length) return null;
  const open = offers.filter((o) => o.status === "offered").length;
  return (
    <details
      open={open > 0}
      className="group rounded-2xl bg-white text-zinc-900 shadow-sm ring-1 ring-amber-300 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-amber-500/40"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-4">
        <span className="text-base font-bold">
          🏀 Team offers <span className="font-normal text-zinc-500">({offers.length})</span>
        </span>
        {open > 0 && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-black">{open} to answer</span>}
      </summary>
      <div className="space-y-2 px-4 pb-4">
        {offers.map((o) => (
          <OfferRow key={o.id} o={o} />
        ))}
      </div>
    </details>
  );
}

function OfferRow({ o }: { o: FamilyOffer }) {
  const router = useRouter();
  const [confirm, confirmDialog] = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const answer = async (accept: boolean) => {
    const ok = await confirm({
      title: accept ? `Accept ${o.team}?` : `Decline ${o.team}?`,
      message: accept
        ? `${o.player} joins ${o.team} once the fee${o.fee ? ` (${o.fee})` : ""} is paid. To change your answer later, ask the Director.`
        : `${o.player}'s spot on ${o.team} goes back to the Director. To change your answer later, ask the Director.`,
      confirmLabel: accept ? "Accept" : "Decline",
      tone: accept ? undefined : "warning",
    });
    if (!ok) return;
    setError(null);
    start(async () => {
      const r = await answerMyOffer(o.id, accept);
      if (!r.ok) setError(r.message);
      router.refresh();
    });
  };
  return (
    <div className={`rounded-xl p-3 ring-1 ${o.status === "offered" ? "ring-amber-300 dark:ring-amber-500/40" : "ring-zinc-950/10 dark:ring-white/10"}`}>
      {confirmDialog}
      <p className="font-semibold">
        {o.player} · {o.team}
      </p>
      <p className="text-sm text-zinc-600 dark:text-zinc-300">
        {[o.level, o.fee ?? "Fee to be set", o.headCoach && `Head Coach ${o.headCoach}`].filter(Boolean).join(" · ")}
      </p>
      {o.gyms.length > 0 && <p className="text-sm text-zinc-500">Practices: {o.gyms.join(", ")}</p>}
      <p className={`mt-1 text-sm font-medium ${o.status === "offered" ? "text-amber-700 dark:text-amber-400" : "text-zinc-500"}`}>
        {LABEL[o.status]}
        {o.status === "offered" ? ` · answer by ${when(o.expiresAt)}` : o.answeredAt ? ` · ${when(o.answeredAt)}${o.answeredBy ? ` by ${o.answeredBy}` : ""}` : ""}
      </p>
      {o.status === "accepted" && <p className="text-sm text-zinc-500">Paying the fee here comes soon; the Director will let you know.</p>}
      {error && <Alert tone="red">{error}</Alert>}
      {o.status === "offered" && (
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={busy} onClick={() => answer(true)} className={`${primaryBtn} flex-1`}>
            Accept
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => answer(false)}
            className="flex-1 rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-zinc-950/15 dark:ring-white/20"
          >
            Decline
          </button>
        </div>
      )}
    </div>
  );
}
