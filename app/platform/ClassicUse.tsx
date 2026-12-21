import { classicReport } from "@/lib/classic-view";
import { db } from "@/lib/db";
import { TZ } from "@/lib/time";
import { CollapseCard } from "../ui";

// ↩ Classic view use (Earl, Dec 21), on the CourtCaptain page (its staff only; the page checks): the last 7 days of
// people going back to the old view, the pages and cards they opened there, and who. lib/classic-view.ts.
export default async function ClassicUse() {
  // Before its table exists (migration 272), nothing shows rather than the page failing.
  const r = await classicReport({ pool: db, now: () => new Date() }, 7).catch((e) => {
    console.error("Classic view use failed:", e);
    return null;
  });
  if (!r) return null;
  const when = (iso: string) =>
    new Date(iso).toLocaleString("en-US", { timeZone: TZ, weekday: "short", hour: "numeric", minute: "2-digit" });
  const list = (rows: { what: string; n: number; people: number }[], none: string) =>
    rows.length ? (
      <ol className="space-y-1 text-sm">
        {rows.map((x) => (
          <li key={x.what} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">{x.what}</span>
            <span className="shrink-0 tabular-nums text-zinc-500">
              {x.n}× · {x.people} {x.people === 1 ? "person" : "people"}
            </span>
          </li>
        ))}
      </ol>
    ) : (
      <p className="text-sm text-zinc-500">{none}</p>
    );
  return (
    <div className="mb-4">
      <CollapseCard title="↩ Classic view use" count={r.people}>
        <div className="space-y-4 p-4 pt-0">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Last 7 days: <b>{r.people}</b> {r.people === 1 ? "person" : "people"} switched to the Classic view{" "}
            <b>{r.switches}</b> {r.switches === 1 ? "time" : "times"}; {r.backs} went back to the new view from the bar.
          </p>
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase text-zinc-500">Pages opened in Classic</h3>
            {list(r.pages, "None yet.")}
          </div>
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase text-zinc-500">Cards opened in Classic</h3>
            {list(r.cards, "None yet.")}
          </div>
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase text-zinc-500">Who</h3>
            {r.who.length ? (
              <ol className="space-y-1 text-sm">
                {r.who.map((w, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {w.name || "Someone"}
                      {w.org && <span className="text-zinc-500"> · {w.org}</span>}
                    </span>
                    <span className="shrink-0 tabular-nums text-zinc-500">
                      {w.switches}× · last {when(w.last)}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-zinc-500">No one yet.</p>
            )}
          </div>
        </div>
      </CollapseCard>
    </div>
  );
}
