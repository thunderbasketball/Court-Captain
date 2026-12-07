"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { OutsideCard } from "@/lib/outside-games";
import { askGroupAction, removeOutsideGameAction } from "./actions";
import BulkGames from "./BulkGames";

const TZ = "America/New_York";
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric" });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });

// The games (each with its officials: ✓ accepted, ⏳ not answered, ✕ can't, or Open), ✕ to take one off before it starts;
// + Add games opens the form in place (app/games/BulkGames).
export default function OutsideGames({ org, card }: { org: string; card: OutsideCard }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  // Every court of its gyms, "<gym>-<court>" (a gym with no courts: "<gym>-gym").
  const courts = card.gyms.flatMap((g) => (g.courts.length ? g.courts.map((c) => ({ key: `${g.id}-${c.id}`, name: `${g.name} · ${c.name}` })) : [{ key: `${g.id}-gym`, name: g.name }]));
  const ask = (officialsOrg: string) =>
    start(async () => {
      setErr(null);
      const r = await askGroupAction(org, officialsOrg);
      if (!r.ok) return setErr(r.message);
      router.refresh();
    });
  const remove = (id: string) =>
    start(async () => {
      setErr(null);
      const r = await removeOutsideGameAction(id);
      if (!r.ok) return setErr(r.message);
      router.refresh();
    });
  return (
    <div className="space-y-3">
      <p className="text-sm text-zinc-500">Games your teams play in another league, at your courts. Each goes on your officials group&apos;s Games to officiate board.</p>
      {!card.groups.length && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          No officials group has accepted your organization yet. Ask one below; once it accepts, you can add games.
        </p>
      )}
      {/* Officials groups: Ask, Waiting, Accepted or Declined (ask again). */}
      {card.asks.length > 0 && (
        <details className="rounded-lg ring-1 ring-zinc-950/5 dark:ring-white/10" open={!card.groups.length}>
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium select-none">Officials groups ({card.groups.length} accepted)</summary>
          <ul className="divide-y divide-zinc-100 px-3 pb-2 dark:divide-white/5">
            {card.asks.map((a) => (
              <li key={a.org} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                <span>
                  <span className="font-medium">{a.name}</span>
                  {a.status !== "none" && (
                    <span className="ml-2 text-xs text-zinc-500">
                      {a.status === "approved" ? "✓ Accepted" : a.status === "pending" ? "Waiting" : "Declined"}
                      {a.requestedBy && ` · asked by ${a.requestedBy}`}
                    </span>
                  )}
                </span>
                {card.canEdit && (a.status === "none" || a.status === "declined") && (
                  <button type="button" disabled={busy} onClick={() => ask(a.org)} className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold text-scenic-navy ring-1 ring-scenic-navy/30 dark:text-white dark:ring-white/20">
                    {a.status === "declined" ? "Ask again" : "Ask to officiate"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {card.canEdit && card.groups.length > 0 && (
        <div>
          {!open ? (
            <button type="button" onClick={() => setOpen(true)} className="rounded-full bg-scenic-navy px-3.5 py-1.5 text-sm font-semibold text-white">
              + Add games
            </button>
          ) : (
            <BulkGames org={org} courts={courts} groups={card.groups} onSaved={() => router.refresh()} onClose={() => setOpen(false)} />
          )}
        </div>
      )}
      {err && <p className="text-sm text-red-600 dark:text-red-400">{err}</p>}
      {card.games.length ? (
        <ul className="divide-y divide-zinc-100 dark:divide-white/5">
          {card.games.map((g) => (
            <li key={g.id} className={`flex items-start justify-between gap-2 py-2 text-sm ${g.started ? "opacity-60" : ""}`}>
              <span className="min-w-0">
                <span className="block text-xs text-zinc-500">
                  {dayLabel(g.start)} · {timeLabel(g.start)} · {g.minutes} min · {g.place}
                </span>
                <span className="block font-medium">{g.name}</span>
                <span className="block text-xs text-zinc-500">
                  🦓 {g.group}:{" "}
                  {Array.from({ length: g.refs }, (_, i) => {
                    const o = g.officials.find((x) => x.position === i + 1);
                    return (
                      <span key={i} className={o ? (o.answer === "no" ? "font-semibold text-red-600" : "") : "font-semibold text-amber-700 dark:text-amber-400"}>
                        {i > 0 && ", "}
                        {o ? `${o.answer === "yes" ? "✓" : o.answer === "no" ? "✕" : "⏳"} ${o.name}` : "Open"}
                      </span>
                    );
                  })}
                </span>
              </span>
              {card.canEdit && !g.started && (
                <button type="button" disabled={busy} onClick={() => remove(g.id)} aria-label={`Take off the ${g.name} game`} className="shrink-0 px-1 text-zinc-400 hover:text-red-600">
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-500">No games yet.</p>
      )}
    </div>
  );
}
