"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { inputCls } from "../../../ui";
import { Toast } from "../../../client-ui";
import { money } from "@/lib/program-options";
import { markTransferPaid, transferDay } from "../actions";

const smallBtn = "rounded-full px-3 py-1 text-xs font-medium ring-1 disabled:opacity-50";
const navy = "text-scenic-navy ring-scenic-navy/30 dark:text-zinc-200 dark:ring-white/20";
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

export type TransferRow = { id: string; from: string; to: string; toGames: number; owedCents: number; why: string | null; by: string; at: string; emailedTo: string[]; paidBy: string | null };
type Fees = { single_1: number; single_2: number; single_2nd: number };

// A team's transfers (each line), with Mark paid for an owed invoice (Scenic City's Owners).
export function TransferHistory({ list, canMarkPaid }: { list: TransferRow[]; canMarkPaid: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  if (!list.length) return null;
  return (
    <ul className="mt-1 space-y-1 text-xs text-zinc-600 dark:text-zinc-300">
      {list.map((t) => (
        <li key={t.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>
            ⇄ {day(t.from)} → {day(t.to)} ({t.toGames === 2 ? "2 games" : "1 game"}) · by {t.by}
            {t.why && ` · ${t.why}`}
            {t.emailedTo.length > 0 && ` · emailed ${t.emailedTo.join(", ")}`}
          </span>
          {t.owedCents > 0 && (
            <span className={t.paidBy ? "text-emerald-700 dark:text-emerald-400" : "font-semibold text-red-600 dark:text-red-400"}>
              Invoice T{t.id} {money(t.owedCents)} {t.paidBy ? `paid (${t.paidBy})` : "UNPAID"}
            </span>
          )}
          {t.owedCents > 0 && canMarkPaid && (
            <button
              type="button"
              disabled={busy}
              className={`${smallBtn} ${navy}`}
              onClick={() =>
                start(async () => {
                  const r = await markTransferPaid(t.id, !t.paidBy);
                  setMsg(r.ok ? `Invoice T${t.id} marked ${t.paidBy ? "unpaid" : "paid"}.` : r.message);
                  if (r.ok) router.refresh();
                })
              }
            >
              {t.paidBy ? "Mark unpaid" : "Mark paid"}
            </button>
          )}
        </li>
      ))}
      {msg && <Toast key={msg} message={msg} />}
    </ul>
  );
}

// Directors of Events: move one of the team's Game Days (a past one too, when it had no game that day) to another still to come, earlier or later. Opens in place: the day it can't make, the day
// it moves to, 1 or 2 games there, a note; shows what it costs before moving. The server checks everything again.
export function TransferDay({
  programId,
  teamId,
  name,
  allSeason,
  days,
  gameDates,
  fees,
  paid,
}: {
  programId: string;
  teamId: string;
  name: string;
  allSeason: boolean;
  days: { date: string; kinds: string[] }[]; // its Single Days that can move (lib: movableDays)
  gameDates: string[]; // the League's Game Days from today on
  fees: Fees;
  paid: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(days[0]?.date ?? "");
  const [to, setTo] = useState("");
  const fromDay = days.find((d) => d.date === from);
  const fromGames = fromDay?.kinds.some((k) => k !== "single_1") ? 2 : 1;
  const [games, setGames] = useState<1 | 2>(allSeason ? 2 : (fromGames as 1 | 2));
  const [why, setWhy] = useState("");
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  if (!days.length || !gameDates.length) return null;
  const taken = new Set(days.map((d) => d.date));
  const later = gameDates.filter((d) => d !== from && !taken.has(d)); // any Game Day still to come, earlier or later
  const fee = (k: string) => fees[k as keyof Fees] ?? 0;
  const fromCents = (fromDay?.kinds ?? []).reduce((s, k) => s + fee(k), 0);
  const toCents = allSeason ? fees.single_2nd : games === 1 ? fees.single_1 : fees.single_2;
  const diff = toCents - fromCents;
  const cost =
    diff > 0
      ? paid
        ? `${money(diff)} more: an invoice for it is emailed to the coaches.`
        : `${money(diff)} more (not paid yet: the new total applies).`
      : diff < 0
        ? `${money(-diff)} less: the email says you'll be in touch about it.`
        : "Same price: nothing more to pay.";
  return (
    <div className="mt-2">
      <button type="button" className={`${smallBtn} ${navy}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        ⇄ Transfer to another Game Day
      </button>
      {open && (
        <div className="mt-2 space-y-2 rounded-xl bg-zinc-50 p-3 dark:bg-white/5">
          <label className="block text-xs font-medium text-zinc-500">
            Move from
            <select className={inputCls} value={from} onChange={(e) => (setFrom(e.target.value), setTo(""))}>
              {days.map((d) => (
                <option key={d.date} value={d.date}>
                  {day(d.date)} ({d.kinds.some((k) => k !== "single_1") ? "2 games" : "1 game"})
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-zinc-500">
            Move to
            <select className={inputCls} value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Pick a Game Day</option>
              {later.map((d) => (
                <option key={d} value={d}>
                  {day(d)}
                </option>
              ))}
            </select>
          </label>
          {!allSeason && (
            <div className="flex gap-2 text-sm">
              {([1, 2] as const).map((n) => (
                <label key={n} className="flex items-center gap-1">
                  <input type="radio" name={`games-${teamId}`} checked={games === n} onChange={() => setGames(n)} />
                  {n === 1 ? `1 game (${money(fees.single_1)})` : `2 games (${money(fees.single_2)})`}
                </label>
              ))}
            </div>
          )}
          <input className={inputCls} maxLength={300} placeholder="Note (optional): why it moved" value={why} onChange={(e) => setWhy(e.target.value)} />
          {to && <p className="text-xs text-zinc-600 dark:text-zinc-300">{cost} {from < gameDates[0] ? `It had no game on ${day(from)}.` : `Its game on ${day(from)}, if placed, gets TBD in its place.`}</p>}
          <button
            type="button"
            disabled={busy || !to}
            className={`${smallBtn} bg-scenic-navy px-4 py-2 text-sm text-white ring-scenic-navy dark:bg-white dark:text-scenic-navy`}
            onClick={() =>
              start(async () => {
                const r = await transferDay({ programId, teamId, from, to, games, why });
                if (!r.ok) return setMsg(r.message);
                setMsg(
                  `${name} moved to ${day(to)}.` +
                    (r.transfer.owedCents ? ` Invoice T${r.transfer.id} for ${money(r.transfer.owedCents)}` : "") +
                    (r.emailed.length ? ` Emailed ${r.emailed.join(", ")}.` : " No coach email on file: tell them yourself.") +
                    (r.tbd ? ` ${day(from)}: TBD in its place.` : ""),
                );
                setOpen(false);
                setTo("");
                setWhy("");
                router.refresh();
              })
            }
          >
            Transfer
          </button>
        </div>
      )}
      {msg && <Toast key={msg} message={msg} />}
    </div>
  );
}
