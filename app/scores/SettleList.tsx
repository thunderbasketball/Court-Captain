"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { IncidentToAnswer } from "@/lib/game-incidents";
import { timeLabel } from "@/lib/time";
import { settleGameIncident } from "./actions";

const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const WHO = { player: "Player", coach: "Coach", bench: "Bench", fan: "Fan" } as const;

// To settle (lib/game-incidents incidentsToSettle): technicals and ejections one side reported and the other rejected.
// The League (To Do) or the officials' Schedulers (Games to officiate) decide: It stands, or Remove it (then it counts for
// nothing, suspensions included). Who settled it is kept.
export default function SettleList({ list, canAct }: { list: IncidentToAnswer[]; canAct: boolean }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const settle = (id: string, how: "stands" | "removed") =>
    start(async () => {
      setErr(null);
      const r = await settleGameIncident(id, how);
      if (!r.ok) return setErr(r.message);
      router.refresh();
    });
  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">Reported by one side and rejected by the other. Check with both, then decide.</p>
      <ul className="divide-y divide-zinc-100 dark:divide-white/5">
        {list.map((x) => (
          <li key={x.id} className="space-y-1 py-2 text-sm">
            <p className="text-xs text-zinc-500">
              {dayLabel(x.day)}
              {x.starts && ` · ${timeLabel(x.starts)}`} · {x.away} at {x.home} · {x.program}
            </p>
            <p>
              <span className={`font-semibold ${x.kind === "ejection" ? "text-red-700 dark:text-red-300" : "text-amber-800 dark:text-amber-300"}`}>
                {x.kind === "ejection" ? "🟥 Ejection" : "🟨 Technical"}
              </span>{" "}
              · {x.team}: <span className="font-medium">{x.name ?? WHO[x.who]}</span>
              {x.note && <span className="text-zinc-500"> · {x.note}</span>}
            </p>
            <p className="text-xs text-zinc-500">Reported by {x.notedBy}</p>
            <p className="text-xs font-medium text-red-700 dark:text-red-300">{x.status.replace(" · the League settles it", "")}</p>
            {canAct && (
              <div className="flex gap-2 pt-1">
                <button type="button" disabled={busy} onClick={() => settle(x.id, "stands")} className="rounded-full bg-zinc-800 px-3 py-1 text-xs font-semibold text-white disabled:opacity-40 dark:bg-zinc-200 dark:text-zinc-900">
                  It stands
                </button>
                <button type="button" disabled={busy} onClick={() => settle(x.id, "removed")} className="rounded-full px-3 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-600/40 disabled:opacity-40 dark:text-red-300">
                  Remove it
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {err && <p className="text-xs text-red-600 dark:text-red-400">{err}</p>}
    </div>
  );
}
