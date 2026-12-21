"use client";

// While a visit is in the Classic view (Earl, Dec 21): a thin bar to go back to the new view, and each page and card
// opened is sent to /api/classic so the new view can be improved where people still go back (lib/classic-view.ts).
import { usePathname } from "next/navigation";
import { useEffect } from "react";

function send(kind: "page" | "card", what: string, org: string) {
  fetch("/api/classic", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, what, org }),
    keepalive: true,
  }).catch(() => {});
}

export default function ClassicTracker({ org }: { org: string }) {
  const path = usePathname();
  useEffect(() => {
    send("page", path, org);
  }, [path, org]);
  useEffect(() => {
    // A card opened: its title (the <summary>'s first line). Toggle doesn't bubble, so it's caught on the way down.
    const onToggle = (e: Event) => {
      const d = e.target;
      if (!(d instanceof HTMLDetailsElement) || !d.open) return;
      const title = d.querySelector(":scope > summary")?.textContent ?? "";
      if (title.trim()) send("card", title, org);
    };
    document.addEventListener("toggle", onToggle, true);
    return () => document.removeEventListener("toggle", onToggle, true);
  }, [org]);
  return (
    <div className="flex items-center justify-center gap-2 bg-amber-100 px-3 py-1.5 text-xs text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
      <span>You&apos;re in the Classic view.</span>
      {/* A plain link: /classic is a route that clears the cookie, then opens the new view. */}
      <a href={`/classic?off=1&org=${encodeURIComponent(org)}`} className="font-semibold underline">
        ✨ Back to the new view
      </a>
    </div>
  );
}
