"use client";

// JumpTo: chips that open a card (a grade) and scroll to it (D's standings).

const go = (id: string) => {
  const el = document.getElementById(id);
  if (!el) return;
  if (el instanceof HTMLDetailsElement) el.open = true;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
};

// Chips that open a card and scroll to it. `rows`: a labeled row each (Boys, Girls); `tint`: each chip's colors.
export function JumpTo({
  rows,
}: {
  rows: {
    label?: string;
    items: { id: string; label: string; tint?: string }[];
  }[];
}) {
  return (
    <div className="mb-3 space-y-1.5">
      {rows.map((r, i) => (
        <div
          key={i}
          className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 [scrollbar-width:none]"
        >
          {r.label && (
            <span className="w-12 shrink-0 text-xs font-semibold text-zinc-500">
              {r.label}
            </span>
          )}
          {r.items.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => go(x.id)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap ring-1 ${x.tint ?? "bg-white text-zinc-700 ring-zinc-950/10 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-white/15"}`}
            >
              {x.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
