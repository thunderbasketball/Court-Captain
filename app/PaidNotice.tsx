"use client";

import { useSearchParams } from "next/navigation";
import { bookingLines, fromChoiceCode } from "@/lib/program-options";
import { Toast } from "./client-ui";

// Back from paying a registration fee (app/stripe/paid adds ?paid=…): how it went.
const SAY: Record<string, string> = {
  done: "Paid. Registration complete.",
  pending: "The payment isn't finished, so registration isn't complete yet.",
  cancelled: "Payment cancelled. Nothing was booked.",
  failed: "Paid, but registration couldn't go through. The League will refund it or sort it out.",
};

export default function PaidNotice() {
  const params = useSearchParams();
  const paid = params.get("paid");
  // What was booked stays on the page (a toast fades before it's read).
  const booked = paid === "done" ? fromChoiceCode(params.get("booked")) : null;
  const lines = booked ? bookingLines(booked) : [];
  if (lines.length)
    return (
      <div role="status" className="mx-auto mt-4 w-[calc(100%-2rem)] max-w-xl rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-inset ring-emerald-600/20 lg:max-w-6xl dark:bg-emerald-500/10 dark:text-emerald-200">
        <p className="font-semibold">✓ Paid and booked</p>
        {lines.map((l) => (
          <p key={l.key} className="text-base font-semibold">
            {l.text}
          </p>
        ))}
      </div>
    );
  const message = paid ? SAY[paid] : null;
  return message ? <Toast key={paid} message={message} /> : null;
}
