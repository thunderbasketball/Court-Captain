"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { dialogCls } from "./client-ui";
import { inputCls } from "./ui";
import { saveMyName } from "./name-needed-actions";

// Asked once, on any page, when someone was added with TBD for their first or last name: they type it and Save (it
// can't be closed any other way). Only the TBD part is asked.
export default function NameNeededPopup({ first, last, need }: { first: string; last: string; need: { first: boolean; last: boolean } }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [f, setF] = useState(need.first ? "" : first);
  const [l, setL] = useState(need.last ? "" : last);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  const save = () =>
    start(async () => {
      setError(null);
      const r = await saveMyName(f, l);
      if (!r.ok) return setError(r.message);
      dialog.current?.close();
      router.refresh();
    });
  return (
    <dialog ref={dialog} className={dialogCls} onCancel={(e) => e.preventDefault()} aria-labelledby="name-needed-title">
      <form
        className="space-y-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <h2 id="name-needed-title" className="text-lg font-semibold">
          What&apos;s your name?
        </h2>
        <p className="text-sm text-zinc-500">You were added without your full name. Please fill it in so your teams and League know who you are.</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm">
            First name
            <input value={f} onChange={(e) => setF(e.target.value)} disabled={!need.first} autoComplete="given-name" maxLength={40} className={`${inputCls} mt-1`} />
          </label>
          <label className="text-sm">
            Last name
            <input value={l} onChange={(e) => setL(e.target.value)} disabled={!need.last} autoComplete="family-name" maxLength={40} className={`${inputCls} mt-1`} />
          </label>
        </div>
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <button type="submit" disabled={busy || !f.trim() || !l.trim()} className="w-full rounded-full bg-thunder-blue px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? "Saving…" : "Save"}
        </button>
      </form>
    </dialog>
  );
}
