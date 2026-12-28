"use client";

import { isYahooRun } from "@/lib/email-providers";

// Under "We sent a code to …" on every code screen: only for Yahoo-run addresses (lib/email-providers.ts), which
// Yahoo turns away when the inbox is full. `onChange` shows "Use a different email" (left out where the email can't
// be changed there, like Forgot PIN, which uses the email on the account).
export default function YahooNote({ email, onChange, busy }: { email: string | null | undefined; onChange?: () => void; busy?: boolean }) {
  if (!isYahooRun(email)) return null;
  return (
    <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-800">
      <p>
        <strong>Using Yahoo or AOL?</strong> Yahoo sometimes refuses our email when the inbox is full. No code within a minute? Check
        Spam{onChange ? ", or use a different email (Gmail works well)." : ", or ask your organization's Director to change the email on your account."}
      </p>
      {onChange && (
        <button type="button" disabled={busy} onClick={onChange} className="mt-2 font-semibold text-amber-900 underline underline-offset-2 disabled:opacity-50 dark:text-amber-200">
          Use a different email
        </button>
      )}
    </div>
  );
}
