"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { FamilyOffer } from "@/lib/roster-offers";
import { payChoice } from "@/lib/fee-split";
import { Alert, useConfirm } from "../client-ui";
import StripeInPage, { payInPage } from "../StripeInPage";
import { primaryBtn } from "../ui";
import { answerMyOffer, payMyOffer } from "./actions";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const LABEL: Record<FamilyOffer["status"], string> = {
  offered: "Waiting for your answer",
  accepted: "Accepted · payment due",
  declined: "Declined",
  expired: "Expired",
  withdrawn: "Withdrawn",
  closed: "Closed: two teams accepted",
  unpaid: "Not paid in time: the spot went back to the Director",
};
const usd = (c: number) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;

// 🏀 Team offers (Earl, Dec 22: Spring rosters), at the top of 👪 My family: each team that offered one of the parent's
// players a spot, with its level, fee, Head Coach and practice gyms, open 4 days. Accept or Decline: the first answer
// from either parent counts. Accepted: pay to finish joining (paying comes next). The server checks it all again.
// `cardFee`: whether the family pays the card fee on top (null: paying by card isn't set up).
export default function FamilyOffers({ offers, cardFee }: { offers: FamilyOffer[]; cardFee: boolean | null }) {
  if (!offers.length) return null;
  const open = offers.filter((o) => o.status === "offered" || (o.status === "accepted" && !o.paid)).length;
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
          <OfferRow key={o.id} o={o} cardFee={cardFee} />
        ))}
      </div>
    </details>
  );
}

function OfferRow({ o, cardFee }: { o: FamilyOffer; cardFee: boolean | null }) {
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
        {o.status === "accepted" && o.paid
          ? o.paid.waived
            ? "On the team · fee waived"
            : o.paid.count >= o.paid.of
              ? "On the team · paid"
              : `On the team · ${o.paid.count} of ${o.paid.of} payments made`
          : LABEL[o.status]}
        {o.status === "offered" ? ` · answer by ${when(o.expiresAt)}` : o.answeredAt ? ` · ${when(o.answeredAt)}${o.answeredBy ? ` by ${o.answeredBy}` : ""}` : ""}
      </p>
      {o.status === "accepted" && !o.paid && <Pay o={o} cardFee={cardFee} />}
      {o.status === "accepted" && o.paid?.nextDue && (
        <p className="text-sm text-zinc-500">Next payment {dateLabel(o.paid.nextDue)}, charged to the same card.</p>
      )}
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

const dateLabel = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
};

// Accepted, nothing paid yet: pay in full, or the 1st of its payments, due by payBy. Stripe's card form opens here.
function Pay({ o, cardFee }: { o: FamilyOffer; cardFee: boolean | null }) {
  const [form, setForm] = useState<{ clientSecret: string; account: string; amount: string; what: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (o.feeCents === null || o.feeCents <= 0) return <p className="text-sm text-zinc-500">{"The Director will set this team's fee; you'll pay it here."}</p>;
  if (cardFee === null || !payInPage) return <p className="text-sm text-zinc-500">{"Paying by card isn't set up yet; the Director will let you know."}</p>;
  const c = payChoice(o.feeCents, o.payments, cardFee);
  const plus = (fee: number) => (fee ? ` + ${usd(fee)} card fee` : "");
  const open = (plan: "full" | "parts") => {
    setError(null);
    start(async () => {
      const r = await payMyOffer(o.id, plan);
      if (!r.ok) return setError(r.message);
      setForm({
        clientSecret: r.clientSecret,
        account: r.account,
        amount: plan === "full" ? usd(c.full.cents + c.full.card) : usd(c.parts!.first + c.parts!.card),
        what: plan === "full" ? `${o.team} fee, in full` : `${o.team} fee, payment 1 of ${c.parts!.n}`,
      });
    });
  };
  if (form)
    return (
      <div className="mt-2">
        <StripeInPage pay={form} amount={form.amount} what={form.what} onCancel={() => setForm(null)} />
      </div>
    );
  return (
    <div className="mt-2 space-y-2">
      {o.payBy && <p className="text-sm font-medium text-amber-700 dark:text-amber-400">Pay by {when(o.payBy)} to keep the spot.</p>}
      {error && <Alert tone="red">{error}</Alert>}
      <button type="button" disabled={busy} onClick={() => open("full")} className={`${primaryBtn} w-full`}>
        Pay in full: {usd(c.full.cents)}
        {plus(c.full.card)}
      </button>
      {c.parts && (
        <button
          type="button"
          disabled={busy}
          onClick={() => open("parts")}
          className="w-full rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-zinc-950/15 dark:ring-white/20"
        >
          Pay in {c.parts.n} parts: {usd(c.parts.first)}
          {plus(c.parts.card)} now, then {c.parts.n - 1} monthly
        </button>
      )}
      {c.parts && <p className="text-xs text-zinc-500">Paying in parts saves your card for the monthly payments.</p>}
    </div>
  );
}
