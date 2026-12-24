"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "../client-ui";
import { fieldLabel, inputCls, primaryBtn } from "../ui";
import { SIZES } from "@/lib/uniform-fields";
import { changeUniformSettings } from "./actions";

// The organization gear's CourtUniforms card (its Owners and Admins): the New uniform design date, the Uniform fee and the
// sizes offered. The vendor's email stays in the Uniforms card's ⚙.
export default function UniformSettingsForm({
  org,
  designDate,
  feeCents,
  sizes,
  setBy,
}: {
  org: string;
  designDate: string | null;
  feeCents: number | null;
  sizes: string[];
  setBy: string | null;
}) {
  const router = useRouter();
  const [date, setDate] = useState(designDate ?? "");
  const [fee, setFee] = useState(feeCents == null ? "" : (feeCents / 100).toFixed(2));
  const [picked, setPicked] = useState<string[]>(sizes);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        const r = await changeUniformSettings(org, date, fee, picked);
        setBusy(false);
        setMsg(r.ok ? { ok: true, text: "Saved ✓" } : { ok: false, text: r.message });
        if (r.ok) router.refresh();
      }}
    >
      <label className="block">
        <span className={fieldLabel}>New uniform design date</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
        <span className="mt-1 block text-xs text-zinc-500">
          A player whose last uniform order is before this date, or who never ordered, will be asked to order one. Leave it empty if
          the design hasn&apos;t changed.
        </span>
      </label>
      <label className="block">
        <span className={fieldLabel}>Uniform fee</span>
        <span className="flex items-center gap-1">
          <span className="text-sm text-zinc-500">$</span>
          <input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="65.00" className={inputCls} />
        </span>
        <span className="mt-1 block text-xs text-zinc-500">Families pay it as its own card payment when they order (coming next).</span>
      </label>
      <fieldset>
        <legend className={fieldLabel}>Sizes offered</legend>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {SIZES.map((s) => {
            const on = picked.includes(s);
            return (
              <button
                key={s}
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(on ? picked.filter((x) => x !== s) : SIZES.filter((x) => x === s || picked.includes(x)))}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${
                  on ? "bg-thunder-blue text-white ring-thunder-blue" : "text-zinc-500 ring-zinc-950/15 dark:ring-white/15"
                }`}
              >
                {s}
              </button>
            );
          })}
        </div>
      </fieldset>
      {msg && <Alert tone={msg.ok ? "green" : "red"}>{msg.text}</Alert>}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy} className={primaryBtn}>
          {busy ? "Saving…" : "Save"}
        </button>
        {setBy && <span className="text-xs text-zinc-500">Last set by {setBy}</span>}
      </div>
    </form>
  );
}
