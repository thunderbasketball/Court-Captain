"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sendBackupPacket } from "./actions";

// CourtCaptain's Owners: email the Game Day backup packet now (after late schedule changes, or to check it works).
export default function SendBackupPacket() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="space-y-1">
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          start(async () => {
            const r = await sendBackupPacket();
            setMsg(
              r.ok
                ? { ok: true, text: `Sent to ${(r.sent as string[]).join(", ")} for ${(r.days as string[]).length} Game Day${(r.days as string[]).length === 1 ? "" : "s"}.` }
                : { ok: false, text: r.message },
            );
            router.refresh();
          })
        }
        className="rounded-full bg-scenic-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-scenic-navy"
      >
        {busy ? "Sending…" : "📦 Email the backup packet now"}
      </button>
      {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{msg.text}</p>}
    </div>
  );
}
