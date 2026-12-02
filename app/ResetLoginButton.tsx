"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { resetMemberLogin } from "./reset-login/actions";
import { Toast, useConfirm } from "./client-ui";

// Reset (a yellow pill, beside Remove where there is one) resets a login (asks first): PIN back to 1234, email cleared, logged out everywhere. Shown only to people who may
// reset this person (lib/login-reset.ts); the server checks again.
export function ResetLoginButton({ org, coachId, name }: { org: string; coachId: string; name: string }) {
  const router = useRouter();
  const [confirm, dialog] = useConfirm();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  return (
    <>
      <button
        type="button"
        disabled={busy}
        aria-label={`Reset ${name}'s login (PIN 1234, clear email)`}
        title={`Reset ${name}'s login (PIN 1234, clear email)`}
        className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900 ring-1 ring-amber-300 hover:bg-amber-200 disabled:opacity-50 dark:bg-amber-500/20 dark:text-amber-200 dark:ring-amber-400/40"
        onClick={async () => {
          const ok = await confirm({
            title: `Reset ${name}'s login?`,
            message: (
              <>
                <p>
                  Their PIN goes back to <strong className="font-semibold">1234</strong>, their email is cleared, and they&apos;re
                  logged out everywhere.
                </p>
                <p className="mt-2">At their next login they enter an email, confirm it with a code, and choose a new PIN.</p>
              </>
            ),
            confirmLabel: "Reset login",
            tone: "warning",
          });
          if (!ok) return;
          start(async () => {
            const r = await resetMemberLogin(org, coachId);
            setMsg(r.ok ? `${name}'s login was reset.` : r.message);
            if (r.ok) router.refresh();
          });
        }}
      >
        {busy ? "Resetting…" : "Reset"}
      </button>
      {msg && <Toast key={msg} message={msg} />}
      {dialog}
    </>
  );
}
