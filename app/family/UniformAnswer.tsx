"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { KidUniform } from "@/lib/family-team";
import { Alert } from "../client-ui";
import { primaryBtn } from "../ui";
import { answerMyUniform } from "./actions";

const day = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const short = (d: Date | string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

// 👕 Uniform, on their player's team in 👪 My family (CourtUniforms step 3, Earl, Dec 24): their last uniform order (any Season),
// a nudge when the organization's New uniform design is newer, and "Needs a uniform?" Yes (with a size from the ones offered)
// or No. Their coach and the Director see the answer, with who and when. The server checks it's their player.
export default function UniformAnswer({
  teamId,
  player,
  firstName,
  u,
  sizes,
  designDate,
  current,
  taken,
}: {
  teamId: string;
  player: string;
  firstName: string;
  u: KidUniform;
  sizes: string[];
  designDate: string | null;
  current: string | null; // their number on this team now
  taken: string[]; // other players' numbers on the team
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [size, setSize] = useState(u.answerSize ?? u.lastOrder?.size ?? "");
  const [editing, setEditing] = useState(!u.answer);
  const [number, setNumber] = useState(u.answerNumber ?? current ?? u.lastOrder?.number ?? "");
  const [alt, setAlt] = useState(u.answerAlt ?? "");
  const send = (needs: boolean) =>
    start(async () => {
      setError(null);
      if (needs && !size) return setError("Pick a size.");
      if (needs && (!number.trim() || !alt.trim())) return setError("Pick a number, and an alternate in case it's taken.");
      const r = await answerMyUniform(teamId, player, needs, needs ? size : null, needs ? number : null, needs ? alt : null);
      if (!r.ok) return setError(r.message);
      setEditing(false);
      router.refresh();
    });

  return (
    <div className="space-y-2 rounded-xl bg-zinc-50 p-3 text-sm ring-1 ring-zinc-950/5 dark:bg-white/5 dark:ring-white/10">
      <p className="font-semibold">👕 Uniform</p>
      <p className="text-zinc-600 dark:text-zinc-300">
        {u.lastOrder
          ? `Last ordered ${day(u.lastOrder.on)}: ${[u.lastOrder.number && `#${u.lastOrder.number}`, u.lastOrder.size].filter(Boolean).join(" ") || "uniform"}`
          : "No uniform ordered yet."}
      </p>
      {u.registered ? (
        <p className="text-zinc-600 dark:text-zinc-300">You ordered a uniform at registration. To change it, ask your coach.</p>
      ) : (
        <>
          {u.newDesign && designDate && !u.asked && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 font-medium text-amber-800 ring-1 ring-amber-600/20 ring-inset dark:bg-amber-500/10 dark:text-amber-300">
              A new uniform design is out ({day(designDate)}). {firstName} hasn&apos;t ordered one since: answer Yes to order.
            </p>
          )}
          {u.asked && <p className="text-zinc-600 dark:text-zinc-300">A new uniform is on the next order.</p>}
          {!editing && u.answer ? (
            <p className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Needs a uniform? <span className="font-semibold">
                  {u.answer === "yes"
                    ? `Yes, ${u.answerSize}${u.answerNumber ? `, #${u.answerNumber}` : ""}${u.answerAlt ? ` (or #${u.answerAlt})` : ""}`
                    : "No"}
                </span>
                <span className="text-xs text-zinc-500">
                  {" "}
                  · {u.answeredBy}
                  {u.answeredAt && `, ${short(u.answeredAt)}`}
                </span>
              </span>
              <button type="button" onClick={() => setEditing(true)} className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                Change
              </button>
            </p>
          ) : (
            <div className="space-y-2">
              <p className="font-medium">Does {firstName} need a uniform?</p>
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
                <label className="flex items-center gap-2">
                  <span className="text-zinc-600 dark:text-zinc-300">Number #</span>
                  <input
                    inputMode="numeric"
                    maxLength={2}
                    value={number}
                    onChange={(e) => setNumber(e.target.value.replace(/\D/g, ""))}
                    className="w-14 rounded-lg bg-white px-2 py-1.5 text-center ring-1 ring-zinc-950/15 dark:bg-zinc-900 dark:ring-white/20"
                  />
                </label>
                <label className="flex items-center gap-2">
                  <span className="text-zinc-600 dark:text-zinc-300">Alternate #</span>
                  <input
                    inputMode="numeric"
                    maxLength={2}
                    value={alt}
                    onChange={(e) => setAlt(e.target.value.replace(/\D/g, ""))}
                    className="w-14 rounded-lg bg-white px-2 py-1.5 text-center ring-1 ring-zinc-950/15 dark:bg-zinc-900 dark:ring-white/20"
                  />
                </label>
              </div>
              {taken.length > 0 && (
                <p className="text-xs text-zinc-500">
                  Taken on this team: {taken.map((n) => `#${n}`).join(", ")}. If your number is taken, your player gets the alternate.
                </p>
              )}
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => send(true)} className={`${primaryBtn} flex-1`}>
                  Yes
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => send(false)}
                  className="flex-1 rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-zinc-950/15 dark:ring-white/20"
                >
                  No
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {error && <Alert tone="red">{error}</Alert>}
    </div>
  );
}
