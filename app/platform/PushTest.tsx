"use client";

import { useState, useTransition } from "react";
import { sendTestPush } from "./actions";

// 📲 Phone app: send yourself a test notification (app/platform/actions.ts sendTestPush; lib/push.ts).
export default function PushTest({ phones }: { phones: number }) {
  const [busy, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="space-y-2">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        {phones === 0
          ? "No phone of yours has the CourtCaptain app with notifications allowed yet. Open the app, log in and tap Allow."
          : `${phones} phone${phones === 1 ? "" : "s"} of yours get${phones === 1 ? "s" : ""} notifications.`}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const r = await sendTestPush();
            setNote(r.ok ? { ok: true, text: `Sent to ${r.sent} phone${r.sent === 1 ? "" : "s"}.` } : { ok: false, text: r.message });
          })
        }
        className="rounded-xl bg-thunder-blue px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
      >
        {busy ? "Sending…" : "Send me a test notification"}
      </button>
      {note && <p className={`text-sm ${note.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{note.text}</p>}
    </div>
  );
}
