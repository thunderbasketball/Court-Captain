"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { WrittenInTodo } from "@/lib/written-in";
import { timeLabel } from "@/lib/time";
import { fixGameWrittenIn } from "./actions";

const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

// To Do → Players written in (lib/written-in.ts): each roster error reported with a score, for the team's organization
// and the League: the game, the team, the details and who reported it; Fixed ✓ once the roster is put right (who is kept).
export default function WrittenInTodoList({ list, canAct }: { list: WrittenInTodo[]; canAct: boolean }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const fix = (id: string) =>
    start(async () => {
      setErr(null);
      const r = await fixGameWrittenIn(id);
      if (!r.ok) return setErr(r.message);
      router.refresh();
    });
  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-500">Players written in on a scoresheet: fix the team&apos;s roster, then mark it fixed.</p>
      <ul className="divide-y divide-zinc-100 dark:divide-white/5">
        {list.map((x) => (
          <li key={x.id} className="flex items-start justify-between gap-3 py-2 text-sm">
            <span className="min-w-0">
              <span className="block font-semibold">{x.team}</span>
              <span className="block text-xs text-zinc-500">
                {dayLabel(x.day)}
                {x.starts && ` · ${timeLabel(x.starts)}`} · {x.away} at {x.home} · {x.program}
              </span>
              <span className="block whitespace-pre-line">{x.details}</span>
              <span className="block text-xs text-zinc-400">Reported by {x.reportedBy}</span>
            </span>
            {canAct && (
              <button
                type="button"
                disabled={busy}
                onClick={() => fix(x.id)}
                className="shrink-0 rounded-full bg-emerald-600 px-3 py-1 text-xs font-semibold text-white disabled:opacity-40"
              >
                Fixed ✓
              </button>
            )}
          </li>
        ))}
      </ul>
      {err && <p className="text-xs text-red-600 dark:text-red-400">{err}</p>}
    </div>
  );
}
