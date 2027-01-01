"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { KidUniform } from "@/lib/family-team";
import { cardFee as cardFeeOf } from "@/lib/stripe/card-fee";
import { Alert } from "../client-ui";
import StripeInPage, { payInPage } from "../StripeInPage";
import { primaryBtn } from "../ui";
import { answerMyUniform, payMyUniform } from "./actions";

const day = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const short = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
const usd = (c: number) => `$${(c / 100).toFixed(2).replace(/\.00$/, "")}`;

// 👕 Uniform, on their player's team in 👪 My family (CourtUniforms, Earl, Dec 24): their last uniform order (any Season), a
// note when their coach asked them to order or the organization's New uniform design is newer, and "Does … need a uniform?":
// Yes with a size (the ones offered), the number they'd like and an alternate (the coach assigns numbers), or No. With a
// Uniform fee, Yes opens Stripe's card form: it isn't ordered until it's paid. The server checks it all again.
export default function UniformAnswer({
  teamId,
  player,
  firstName,
  u,
  sizes,
  designDate,
  current,
  taken,
  feeCents,
  familyCardFee,
}: {
  teamId: string;
  player: string;
  firstName: string;
  u: KidUniform;
  sizes: string[];
  designDate: string | null;
  current: string | null; // their number on this team now
  taken: string[]; // other players' numbers on the team
  feeCents: number | null; // the organization's Uniform fee (none: ordering is free)
  familyCardFee: boolean | null; // the family pays the card fee on top (null: paying by card isn't set up)
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState(u.answerSize ?? u.lastOrder?.size ?? "");
  // Open to answer unless they've answered, or already have the current uniform (Earl, Jan 1: then no question).
  const hasCurrent = !!u.lastOrder && !u.newDesign && !u.coachAsked;
  const [editing, setEditing] = useState(!u.answer && !hasCurrent);
  const [number, setNumber] = useState(u.answerNumber ?? current ?? u.lastOrder?.number ?? "");
  const [alt, setAlt] = useState(u.answerAlt ?? "");
  const [form, setForm] = useState<{ clientSecret: string; account: string } | null>(null);
  const fee = feeCents ?? 0;
  const card = fee && familyCardFee ? cardFeeOf(fee) : 0;
  const canCard = familyCardFee !== null && payInPage;

  const pay = () =>
    start(async () => {
      setError(null);
      const r = await payMyUniform(teamId, player);
      if (!r.ok) return setError(r.message);
      setForm({ clientSecret: r.clientSecret, account: r.account });
    });
  const send = (needs: boolean) =>
    start(async () => {
      setError(null);
      if (needs && !size) return setError("Pick a size.");
      if (needs && (!number.trim() || !alt.trim())) return setError("Pick a number, and an alternate in case it's taken.");
      const r = await answerMyUniform(teamId, player, needs, needs ? size : null, needs ? number : null, needs ? alt : null);
      if (!r.ok) return setError(r.message);
      setEditing(false);
      // Ordered with a fee: Stripe's card form opens right away.
      if (r.pay && canCard) {
        const p = await payMyUniform(teamId, player);
        if (!p.ok) setError(p.message);
        else setForm({ clientSecret: p.clientSecret, account: p.account });
      }
      router.refresh();
    });

  const asked = u.answer === "yes" ? `${u.answerSize}${u.answerNumber ? `, #${u.answerNumber}` : ""}${u.answerAlt ? ` (or #${u.answerAlt})` : ""}` : "";
  return (
    <div className="space-y-2 rounded-xl bg-zinc-50 p-3 text-sm ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
      <p className="font-semibold">👕 Uniform</p>
      <p className="text-zinc-600 dark:text-zinc-300">
        {u.lastOrder
          ? `Last ordered ${day(u.lastOrder.on)}: ${[u.lastOrder.number && `#${u.lastOrder.number}`, u.lastOrder.size].filter(Boolean).join(" ") || "uniform"}`
          : "No uniform ordered yet."}
      </p>
      {u.coachAsked && !u.awaiting && !u.asked && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 font-medium text-amber-800 ring-1 ring-amber-600/20 ring-inset dark:bg-amber-500/10 dark:text-amber-300">
          {u.coachAsked} asked you to order a uniform for {firstName}.
        </p>
      )}
      {u.newDesign && designDate && !u.asked && !u.awaiting && !u.coachAsked && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 font-medium text-amber-800 ring-1 ring-amber-600/20 ring-inset dark:bg-amber-500/10 dark:text-amber-300">
          A new uniform design is out ({day(designDate)}). {firstName} hasn&apos;t ordered one since: answer Yes to order.
        </p>
      )}
      {u.asked && !editing && (
        <div className="space-y-1">
          <p className="text-zinc-600 dark:text-zinc-300">
            A new uniform{u.answer === "yes" && asked ? ` (${asked})` : u.answerSize ? ` (${u.answerSize})` : ""} is on the next order. The coach
            assigns the number.
          </p>
          <button type="button" onClick={() => setEditing(true)} className="text-xs font-semibold text-blue-600 dark:text-blue-400">
            Change size or number
          </button>
          <p className="text-xs text-zinc-500">You can change it until it&apos;s sent to the uniform company.</p>
        </div>
      )}
      {form ? (
        <StripeInPage
          pay={form}
          amount={usd(fee + card)}
          what={`${firstName}'s uniform`}
          onCancel={() => setForm(null)}
        />
      ) : u.awaiting && !editing ? (
        <div className="space-y-2">
          <p>
            Ordered: <span className="font-semibold">{asked}</span>
            <span className="text-xs text-zinc-500"> · waiting for payment</span>
          </p>
          {canCard ? (
            <button type="button" disabled={busy} onClick={pay} className={`${primaryBtn} w-full`}>
              Pay {usd(fee)}
              {card ? ` + ${usd(card)} card fee` : ""}
            </button>
          ) : (
            <p className="text-zinc-500">Paying by card isn&apos;t set up yet; the Director will let you know.</p>
          )}
          <p className="text-xs text-zinc-500">It&apos;s ordered once it&apos;s paid. The coach assigns the number.</p>
          <button type="button" onClick={() => setEditing(true)} className="text-xs font-semibold text-blue-600 dark:text-blue-400">
            Change
          </button>
        </div>
      ) : !editing && u.asked ? null : !editing && !u.answer && hasCurrent ? (
        // Already has the current uniform (Earl, Jan 1: "She already ordered a uniform"): no question, just a way to
        // order another.
        <p className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-green-700 dark:text-green-400">✓ Has the current uniform</span>
          <button type="button" onClick={() => setEditing(true)} className="text-xs font-semibold text-blue-600 dark:text-blue-400">
            Order another uniform
          </button>
        </p>
      ) : !editing && u.answer ? (
        <p className="flex flex-wrap items-center justify-between gap-2">
          <span>
            Needs a uniform? <span className="font-semibold">{u.answer === "yes" ? `Yes, ${asked}` : "No"}</span>
            <span className="text-xs text-zinc-500">
              {" "}
              · {u.answeredBy}
              {u.answeredAt && `, ${short(u.answeredAt)}`}
            </span>
          </span>
          <button type="button" onClick={() => setEditing(true)} className="text-xs font-semibold text-blue-600 dark:text-blue-400">
            {u.answer === "yes" && u.lastOrder ? "Order another uniform" : "Change"}
          </button>
        </p>
      ) : (
        <div className="space-y-2">
          <p className="font-medium">{u.asked ? `Change ${firstName}\u2019s size or number` : `Does ${firstName} need a uniform?`}</p>
          <label className="flex items-center gap-2">
            <span className="text-zinc-600 dark:text-zinc-300">Size</span>
            <select
              value={size}
              onChange={(e) => setSize(e.target.value)}
              className="rounded-lg bg-white px-2 py-1.5 ring-1 ring-zinc-950/15 dark:bg-zinc-900 dark:ring-white/20"
            >
              <option value="">Pick…</option>
              {sizes.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-3">
            {(
              [
                ["Number #", number, setNumber],
                ["Alternate #", alt, setAlt],
              ] as const
            ).map(([label, value, set]) => (
              <label key={label} className="flex items-center gap-2">
                <span className="text-zinc-600 dark:text-zinc-300">{label}</span>
                <input
                  inputMode="numeric"
                  maxLength={2}
                  value={value}
                  onChange={(e) => set(e.target.value.replace(/\D/g, ""))}
                  className="w-14 rounded-lg bg-white px-2 py-1.5 text-center ring-1 ring-zinc-950/15 dark:bg-zinc-900 dark:ring-white/20"
                />
              </label>
            ))}
          </div>
          <p className="text-xs text-zinc-500">
            {taken.length > 0 && <>Taken on this team: {taken.map((n) => `#${n}`).join(", ")}. </>}
            The coach assigns numbers: yours if it&apos;s free, else the alternate.
          </p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => send(true)} className={`${primaryBtn} flex-1`}>
              {u.asked ? "Save changes" : fee ? `Yes, order (${usd(fee)}${card ? ` + ${usd(card)} card fee` : ""})` : "Yes"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => (u.asked ? setEditing(false) : send(false))}
              className="flex-1 rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-zinc-950/15 dark:ring-white/20"
            >
              {u.asked ? "Never mind" : "No"}
            </button>
          </div>
          {fee > 0 && !u.asked && <p className="text-xs text-zinc-500">It&apos;s ordered once it&apos;s paid.</p>}
        </div>
      )}
      {error && <Alert tone="red">{error}</Alert>}
    </div>
  );
}
