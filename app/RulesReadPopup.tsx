"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { RulesToRead } from "@/lib/rules-read";
import { dialogCls } from "./client-ui";
import { confirmRulesRead } from "./rules-read-actions";

// Once per League (and again when its rules change), for its teams' staff: its rules on the screen, what changed since
// they last confirmed highlighted and what was taken out listed. "I have read the rules" unlocks at the bottom of them;
// checking it confirms (it can't be closed any other way).
export default function RulesReadPopup({ programId, name, version, changed, sections, removed }: RulesToRead) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [bottom, setBottom] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const atBottom = () => {
    const el = box.current;
    if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 12) setBottom(true);
  };
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    atBottom(); // short rules: already at the bottom
  }, [programId]);

  return (
    <dialog ref={dialog} className={dialogCls} onCancel={(e) => e.preventDefault()} aria-labelledby="rules-read-title">
      <div className="flex max-h-[90vh] flex-col p-5">
        <div className="flex items-center gap-2">
          <span className="text-2xl" aria-hidden>
            📖
          </span>
          <h2 id="rules-read-title" className="text-lg font-semibold">
            {name} rules
          </h2>
        </div>
        <p className="mt-1 text-sm text-zinc-500">
          {changed ? (
            <>
              <span className="font-semibold text-amber-700 dark:text-amber-300">The rules changed.</span> What&apos;s new is{" "}
              <mark className="rounded bg-yellow-200 px-1 text-zinc-950">highlighted</mark>
              {removed.length > 0 && ", and what was taken out is listed first"}. Scroll to the bottom, then check that you&apos;ve read them.
            </>
          ) : (
            "Please read the League's rules. Scroll to the bottom, then check that you've read them."
          )}
        </p>
        <div ref={box} onScroll={atBottom} className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto rounded-xl bg-zinc-50 p-3 text-sm ring-1 ring-zinc-950/5 dark:bg-zinc-800 dark:ring-white/10">
          {removed.length > 0 && (
            <section className="rounded-lg bg-red-50 p-2 ring-1 ring-red-200 dark:bg-red-500/10 dark:ring-red-400/30">
              <h3 className="font-semibold text-red-800 dark:text-red-300">Taken out</h3>
              <div className="mt-1 space-y-1">
                {removed.map((t, i) => (
                  <p key={i} className="text-zinc-600 line-through dark:text-zinc-400">
                    {t}
                  </p>
                ))}
              </div>
            </section>
          )}
          {sections.map((s) => (
            <section key={s.id} className={s.level === 3 ? "ml-3" : ""}>
              {s.title && (
                <h3 className={`${s.level === 1 ? "text-base font-semibold" : "font-semibold"} ${s.isNew ? "rounded bg-yellow-200 px-1 text-zinc-950" : ""}`}>{s.title}</h3>
              )}
              <div className="mt-1 space-y-1.5">
                {s.blocks.map((b, i) =>
                  b.kind === "li" ? (
                    <p key={i} className={`flex gap-2 ${b.isNew ? "rounded bg-yellow-200 text-zinc-950" : ""}`} style={{ paddingLeft: `${b.depth * 1.25}rem` }}>
                      <span aria-hidden>•</span>
                      <span>{b.text}</span>
                    </p>
                  ) : (
                    <p key={i} className={`${b.kind === "row" ? "rounded-lg bg-white px-3 py-1.5 dark:bg-white/5" : ""} ${b.isNew ? "rounded bg-yellow-200 text-zinc-950 dark:bg-yellow-200" : ""}`}>
                      {b.text}
                    </p>
                  ),
                )}
              </div>
            </section>
          ))}
          <p className="pt-2 text-center text-xs text-zinc-400">End of the rules</p>
        </div>
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
        <label className={`mt-4 flex items-center gap-3 rounded-xl px-3 py-3 text-base font-semibold ring-1 ${bottom ? "cursor-pointer bg-emerald-50 ring-emerald-300 dark:bg-emerald-500/10" : "cursor-not-allowed bg-zinc-100 text-zinc-400 ring-zinc-200 dark:bg-white/5 dark:ring-white/10"}`}>
          <input
            type="checkbox"
            className="size-6 accent-emerald-600"
            disabled={!bottom || busy}
            checked={checked}
            onChange={() => {
              setChecked(true);
              start(async () => {
                setError(null);
                const r = await confirmRulesRead(programId, version);
                if (!r.ok) {
                  setChecked(false);
                  return setError(r.message);
                }
                dialog.current?.close();
                router.refresh();
              });
            }}
          />
          {busy ? "Saving…" : bottom ? "I have read the rules" : "Scroll to the bottom to check: I have read the rules"}
        </label>
      </div>
    </dialog>
  );
}
