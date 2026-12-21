"use client";

import type { Waiver } from "@/lib/waivers";

// One waiver to agree to (tryout form and ✍️ Waivers to sign): tap to read; its checkbox is at the bottom of its text
// (Earl, Dec 21), so it's checked after reading. The title shows ✓ Agreed once checked.
export default function WaiverItem({
  w,
  orgName,
  agreed,
  onAgree,
}: {
  w: Waiver;
  orgName: string;
  agreed: boolean;
  onAgree: (on: boolean) => void;
}) {
  return (
    <details
      className={`rounded-xl ring-1 ${agreed ? "ring-green-600/40 bg-green-50/60 dark:bg-green-500/10" : "ring-zinc-950/10 dark:ring-white/10"}`}
    >
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">
        {w.title}{" "}
        {agreed ? (
          <span className="font-semibold text-green-700 dark:text-green-400">
            · ✓ Agreed
          </span>
        ) : (
          <span className="font-normal text-zinc-500">
            · tap to read and agree
          </span>
        )}
      </summary>
      <div className="space-y-2 border-t border-zinc-100 px-3 py-2 text-sm text-zinc-600 dark:border-white/5 dark:text-zinc-300">
        {w.text(orgName).map((t) => (
          <p key={t}>{t}</p>
        ))}
        {w.link && (
          <a
            href={w.link.href}
            target="_blank"
            rel="noopener noreferrer"
            className="block font-semibold text-thunder-blue underline"
          >
            📄 {w.link.label}
          </a>
        )}
        <label className="flex items-start gap-2 rounded-lg bg-zinc-50 p-2 font-semibold text-zinc-900 dark:bg-white/5 dark:text-zinc-100">
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0"
            checked={agreed}
            onChange={(e) => onAgree(e.target.checked)}
          />
          <span>I have read and agree to the {w.title}.</span>
        </label>
      </div>
    </details>
  );
}
