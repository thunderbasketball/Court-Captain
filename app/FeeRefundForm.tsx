"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { refundTeamFee } from "./org/thunder/teams/actions";
import { Toast } from "./client-ui";

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

// Refund a player's Spring team fee, all its payments together (Thunder's Owners; Earl, Dec 24). Opens right here (no
// pop-up): the amount, the most it can be by default (the card fees and 10% admin fee are kept), "Also take the player off
// the team", then a second tap.
export default function FeeRefundForm({
  offerId,
  left,
  admin,
  cardFee,
  methods,
  player,
  team,
  onTeam,
}: {
  offerId: string;
  left: number;
  admin: number;
  cardFee: number;
  methods: ("card" | "cash" | "check")[];
  player: string;
  team: string;
  onTeam: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [remove, setRemove] = useState(false);
  const [amount, setAmount] = useState((left / 100).toFixed(2));
  const [sure, setSure] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (left <= 0) return msg ? <Toast key={msg} message={msg} /> : null;
  const cents = Math.round(Number(amount.replace(/[$,\s]/g, "")) * 100);
  const valid = Number.isFinite(cents) && cents > 0 && cents <= left;
  const how = methods.map((m) => (m === "card" ? "to the card" : `in ${m}`)).join(" and ");
  const byCard = methods.includes("card");
  const other = methods.filter((m) => m !== "card");
  if (!open)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)} className="text-sm font-medium text-thunder-blue dark:text-blue-400">
          Refund…
        </button>
        {msg && <Toast key={msg} message={msg} />}
      </>
    );
  return (
    <div className="mt-1 w-full space-y-2 rounded-xl bg-zinc-50 p-3 dark:bg-white/5">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Refund $
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setSure(false);
          }}
          className="w-28 rounded-lg border border-zinc-300 bg-white px-2 py-1.5 tabular-nums dark:border-white/15 dark:bg-zinc-900"
        />
        <span className="text-xs text-zinc-500">up to {money(left)}</span>
      </label>
      <p className="text-xs text-zinc-500">
        Kept: {cardFee ? `${money(cardFee)} in card fees and ` : ""}the {money(admin)} admin fee (10%).
        {other.length ? ` Give back the ${other.join(" or ")} part that way; this records it.` : ""}
      </p>
      {!valid && amount && <p className="text-xs text-red-600 dark:text-red-400">Enter an amount up to {money(left)}.</p>}
      {onTeam && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={remove}
            onChange={(e) => {
              setRemove(e.target.checked);
              setSure(false);
            }}
            className="mt-0.5 size-4 accent-red-600"
          />
          <span>
            Also take {player} off {team}
            <span className="block text-xs text-zinc-500">And cancel the payments left.</span>
          </span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!valid || busy}
          onClick={() => {
            if (!sure) return setSure(true);
            start(async () => {
              const r = await refundTeamFee(offerId, cents, remove);
              if (!r.ok) return setMsg(r.message);
              setMsg(
                `Refunded ${money(cents)}${"removed" in r && r.removed ? ` and took ${player} off ${team}` : ""}.${byCard ? " Stripe returns it to the card in 5–10 days." : ""}`,
              );
              setOpen(false);
              setSure(false);
              router.refresh();
            });
          }}
          className={`rounded-full px-3.5 py-1.5 text-sm font-semibold text-white disabled:opacity-50 ${sure ? "bg-red-600" : "bg-thunder-blue"}`}
        >
          {busy
            ? "Refunding…"
            : sure
              ? `Yes, refund ${money(cents)} ${how}${remove ? " and take off the team" : ""}`
              : `Refund ${valid ? money(cents) : ""}${remove ? " & take off" : ""}`}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setSure(false);
          }}
          className="rounded-full px-3.5 py-1.5 text-sm font-medium text-zinc-600 ring-1 ring-zinc-950/10 dark:text-zinc-300 dark:ring-white/15"
        >
          Cancel
        </button>
      </div>
      {msg && <Toast key={msg} message={msg} />}
    </div>
  );
}
