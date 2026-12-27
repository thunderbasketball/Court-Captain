"use client";

import { useState } from "react";

// Tracked registration links (Earl, Dec 27): tap a word to copy that event's link for it (/r/<event>/website…).
export default function RegLinkChips({ base, words }: { base: string; words: readonly string[] }) {
  const [copied, setCopied] = useState("");
  return (
    <div className="flex flex-wrap gap-1.5">
      {words.map((w) => (
        <button
          key={w}
          type="button"
          title={`Copy the ${w} link`}
          className="rounded-full px-2.5 py-0.5 text-xs font-medium text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10"
          onClick={async () => {
            await navigator.clipboard.writeText(new URL(`${base}/${w}`, window.location.origin).toString());
            setCopied(w);
            setTimeout(() => setCopied(""), 2000);
          }}
        >
          {copied === w ? "✓ Copied" : `/${w}`}
        </button>
      ))}
    </div>
  );
}
