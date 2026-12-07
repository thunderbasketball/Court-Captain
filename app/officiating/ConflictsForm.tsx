"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ConflictTeam, MyConflict } from "@/lib/official-conflicts";
import { addConflictAction, removeConflictAction } from "./actions";

// The official's conflicts, ✕ to take one off; + Add conflict: pick the team (by Grade), say what the conflict is, Save.
export default function ConflictsForm({ mine, teams, viewOnly }: { mine: MyConflict[]; teams: ConflictTeam[]; viewOnly: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [team, setTeam] = useState<ConflictTeam | null>(null);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const save = () =>
    start(async () => {
      setErr(null);
      if (!team) return setErr("Pick the team.");
      const r = await addConflictAction(team.id, reason);
      if (!r.ok) return setErr(r.message);
      setOpen(false);
      setTeam(null);
      setReason("");
      router.refresh();
    });
  const remove = (id: string) =>
    start(async () => {
      setErr(null);
      const r = await removeConflictAction(id);
      if (!r.ok) return setErr(r.message);
      router.refresh();
    });
  const input = "w-full rounded-md bg-white px-2 py-1.5 text-sm ring-1 ring-zinc-950/15 dark:bg-zinc-900 dark:ring-white/15";
  return (
    <div className="space-y-2">
      {mine.length > 0 ? (
        <ul className="divide-y divide-zinc-100 dark:divide-white/5">
          {mine.map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-2 py-1.5 text-sm">
              <span className="min-w-0">
                <span className="block font-medium">{c.team}</span>
                <span className="block text-xs text-zinc-500">{c.reason}</span>
              </span>
              {!viewOnly && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove(c.id)}
                  aria-label={`Take off ${c.team}`}
                  className="shrink-0 px-1 text-zinc-400 hover:text-red-600"
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-500">None marked.</p>
      )}
      {!viewOnly &&
        (open ? (
          <div className="space-y-2 rounded-lg bg-zinc-50 p-2 dark:bg-white/5">
            {/* The teams in the Leagues their officials groups officiate, by Grade. */}
            {teams.length ? (
              <select value={team?.id ?? ""} onChange={(e) => setTeam(teams.find((t) => t.id === e.target.value) ?? null)} className={input}>
                <option value="">Pick the team…</option>
                {[...new Set(teams.map((t) => t.group))].map((g) => (
                  <optgroup key={g} label={g}>
                    {teams
                      .filter((t) => t.group === g)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            ) : (
              <p className="text-xs text-zinc-500">No League teams yet: your officials group doesn&apos;t officiate a League that&apos;s going on.</p>
            )}
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={200}
              rows={2}
              placeholder="What's the conflict? (for example: my son plays on this team)"
              className={input}
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy || !team || !reason.trim()}
                onClick={save}
                className="rounded-md bg-scenic-navy px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md px-3 py-1.5 text-sm text-zinc-600 ring-1 ring-zinc-950/10 dark:text-zinc-300 dark:ring-white/15"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="rounded-md px-3 py-1.5 text-sm font-semibold text-scenic-navy ring-1 ring-scenic-navy/30 dark:text-white dark:ring-white/20"
          >
            + Add conflict
          </button>
        ))}
      {err && <p className="text-sm text-red-600 dark:text-red-400">{err}</p>}
    </div>
  );
}
