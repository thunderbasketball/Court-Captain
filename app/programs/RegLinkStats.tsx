import { db } from "@/lib/db";
import { eventSlug } from "@/lib/event-link";
import { REG_SOURCES, regSourceCounts } from "@/lib/registration-links";
import RegLinkChips from "./RegLinkChips";

// 📈 An event's tracked registration links and what came through each (Earl, Dec 27). Shown only to its Directors
// of Events (the Programs card checks). New teams count when they register; teams already in the app count as opens.
export default async function RegLinkStats({ event }: { event: { id: string; name: string; startsOn: string | null } }) {
  const rows = await regSourceCounts(db, event.id);
  const base = `/r/${eventSlug(event.name, event.startsOn) || event.id}`;
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-zinc-500">
        Tracked links <span className="font-normal">· tap one to copy it; any short word works (…{base}/church)</span>
      </p>
      <RegLinkChips base={base} words={REG_SOURCES} />
      {rows.length > 0 && (
        <ul className="divide-y divide-zinc-100 text-xs dark:divide-white/10">
          {rows.map((r) => (
            <li key={r.source} className="flex justify-between gap-2 py-1">
              <span className="font-medium">/{r.source}</span>
              <span className="tabular-nums text-zinc-500">
                {r.opens} open{r.opens === 1 ? "" : "s"} · <span className="font-semibold text-zinc-800 dark:text-zinc-200">{r.teams}</span> new team{r.teams === 1 ? "" : "s"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
