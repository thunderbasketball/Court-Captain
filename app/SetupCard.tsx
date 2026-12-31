"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { SetupView } from "@/lib/org-setup";
import { hideSetupCard } from "./setup-actions";

// 📋 Get set up (Earl, Dec 31): the organization's first steps, each ticked from what's in the app. Owners, Admins and
// Directors only (checked on the server before this is sent).
export default function SetupCard({ setup }: { setup: SetupView }) {
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const router = useRouter();
  return (
    <div className="rounded-2xl bg-sky-50 p-3 shadow-lg ring-2 ring-sky-400 dark:bg-sky-950/50">
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <p className="text-sm font-black text-sky-900 dark:text-sky-100">
          📋 Get set up <span className="font-semibold opacity-70">({setup.done} of {setup.required} done)</span>
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            start(async () => {
              const r = await hideSetupCard(setup.org);
              if (r.ok) router.refresh();
              else setErr(r.message);
            })
          }
          title="Put this away for a month"
          className="text-xs font-medium text-sky-800 underline disabled:opacity-50 dark:text-sky-200"
        >
          Not now
        </button>
      </div>
      <ul className="space-y-1.5">
        {setup.steps.map((s) => (
          <li key={s.key} className="flex gap-2 rounded-xl bg-white/80 px-3 py-2 text-sm text-zinc-900 dark:bg-black/20 dark:text-zinc-100">
            <span aria-hidden>{s.done ? "✅" : "☐"}</span>
            <span className="min-w-0">
              <span className={s.done ? "text-zinc-500 line-through" : "font-semibold"}>{s.label}</span>
              {s.optional && !s.done && <span className="text-zinc-500"> (optional)</span>}
              {!s.done && <span className="block text-xs text-zinc-600 dark:text-zinc-300">{s.how}</span>}
            </span>
          </li>
        ))}
      </ul>
      {err && <p className="mt-2 text-xs text-red-700">{err}</p>}
    </div>
  );
}
