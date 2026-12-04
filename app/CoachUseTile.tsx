import type { ReactNode } from "react";
import type { CoachUse, CoachUsePart } from "@/lib/coach-use";

const tone = (percent: number) =>
  percent >= 70
    ? ["text-emerald-600 dark:text-emerald-400", "bg-emerald-500"]
    : percent >= 40
      ? ["text-amber-600 dark:text-amber-400", "bg-amber-500"]
      : ["text-red-600 dark:text-red-400", "bg-red-500"];

function Bar({ percent }: { percent: number }) {
  return (
    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10">
      <div className={`h-full rounded-full ${tone(percent)[1]}`} style={{ width: `${percent}%` }} />
    </div>
  );
}

// Home: the share of its coaches using the app in the last 7 days (or, with `label`, of another count such as its rosters
// complete), at a glance. Tap to open each organization's (a League), each team's or each grade's, fewest first.
export default function CoachUseTile({
  use,
  label = "of coaches used the app in the last 7 days",
  note = "using first. A coach on several counts in each.",
  action,
}: {
  use: CoachUse;
  label?: string;
  note?: string;
  action?: ReactNode; // at the top when opened (remind the coaches)
}) {
  return (
    <details className="group rounded-xl bg-white ring-1 ring-zinc-950/10 dark:bg-zinc-900 dark:ring-white/10">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className={`text-2xl font-semibold tabular-nums ${tone(use.percent)[0]}`}>{use.percent}%</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm">
            {label}{" "}
            <span className="text-zinc-500 tabular-nums">
              ({use.using} of {use.total})
            </span>
          </p>
          <Bar percent={use.percent} />
        </div>
        <span aria-hidden className="text-zinc-400 transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div className="border-t border-zinc-950/5 px-4 py-2.5 dark:border-white/10">
        {action}
        <p className="mb-2 text-xs text-zinc-500">By {use.by}, fewest {note}</p>
        <ul className="grid items-start gap-x-6 gap-y-2 sm:grid-cols-2">
          {use.parts.map((p) => (
            <Part key={p.name} p={p} />
          ))}
        </ul>
      </div>
    </details>
  );
}

// One organization, team or grade: its share. With teams (`kids`), people or what's missing, it opens in place to show them.
function Part({ p, nested = false }: { p: CoachUsePart; nested?: boolean }) {
  const head = (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <span className={`min-w-0 truncate ${nested ? "" : "font-medium"}`}>{p.name}</span>
        {p.missing ? (
          <span className="shrink-0 text-xs font-semibold text-red-600 dark:text-red-400">Not complete</span>
        ) : (
          <span className="shrink-0 tabular-nums">
            <span className={`font-semibold ${tone(p.percent)[0]}`}>{p.percent}%</span>{" "}
            <span className="text-xs text-zinc-500">
              ({p.using} of {p.total})
            </span>
          </span>
        )}
      </div>
      {!p.missing && <Bar percent={p.percent} />}
    </>
  );
  const body = p.kids?.length ? (
    <ul className="mt-1.5 space-y-1.5 border-l-2 border-zinc-100 pl-2 dark:border-white/10">
      {p.kids.map((k, i) => (
        <Part key={`${k.name}-${i}`} p={k} nested />
      ))}
    </ul>
  ) : p.people?.length ? (
    <ul className="mt-1 space-y-0.5 border-l-2 border-zinc-100 pl-2 text-xs dark:border-white/10">
      {p.people.map((x, i) => (
        <li key={i} className="flex items-baseline justify-between gap-2">
          <span className={x.done ? "" : "text-red-600 dark:text-red-400"}>
            {x.done ? <span className="text-emerald-600 dark:text-emerald-400">✓</span> : "✗"} {x.name}
          </span>
          <span className="shrink-0 text-zinc-500 tabular-nums">{x.done ? (x.at ?? "Done") : "Not yet"}</span>
        </li>
      ))}
    </ul>
  ) : p.missing?.length ? (
    <ul className="mt-1 list-disc space-y-0.5 pl-6 text-xs text-red-700 dark:text-red-300">
      {p.missing.map((m) => (
        <li key={m}>{m}</li>
      ))}
    </ul>
  ) : null;
  const cls = `text-sm ${nested ? "text-[13px]" : ""}`;
  if (!body)
    return (
      <li className={cls}>
        {head}
        {p.kids && !nested && <p className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-300">All complete</p>}
      </li>
    );
  return (
    <li className={cls}>
      <details>
        <summary className="flex cursor-pointer list-none items-start gap-1.5 [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="mt-0.5 text-zinc-400 transition-transform [details[open]>summary>&]:rotate-90">
            ›
          </span>
          <div className="min-w-0 flex-1">{head}</div>
        </summary>
        {body}
      </details>
    </li>
  );
}
