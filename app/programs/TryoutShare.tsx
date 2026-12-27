"use client";

import { useState } from "react";

// A registration link (a Season's tryouts; a Scenic City event's team registration, Earl, Dec 26): Share (the phone's
// share sheet: Facebook, Instagram, Messages…), Copy, Open. `text`: what the share says before the link.
export default function TryoutShare({ path, title, text }: { path: string; title: string; text?: string }) {
  const [copied, setCopied] = useState(false);
  const url = () => new URL(path, window.location.origin).toString();
  const btn = "rounded-full px-3 py-1 text-xs font-semibold ring-1 text-thunder-blue ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={`${btn} bg-thunder-blue text-white ring-thunder-blue hover:bg-blue-700 dark:text-white`}
        onClick={async () => {
          if (navigator.share) {
            try {
              await navigator.share({ title, text: text ?? `${title}: register here (free)`, url: url() });
            } catch {
              // closed without sharing
            }
          } else {
            await navigator.clipboard.writeText(url());
            setCopied(true);
          }
        }}
      >
        📣 Share
      </button>
      <button
        type="button"
        className={btn}
        onClick={async () => {
          await navigator.clipboard.writeText(url());
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? "✓ Copied" : "Copy link"}
      </button>
      <a href={path} target="_blank" rel="noopener" className={btn}>
        Open form ↗
      </a>
    </div>
  );
}
