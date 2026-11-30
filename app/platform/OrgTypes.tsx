import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { FEATURES } from "@/lib/features";
import { orgTypeMap } from "@/lib/platform-org-types";

const NAME = new Map<string, string>(FEATURES.map((f) => [f.key, f.name]));
const chip = "rounded-full bg-zinc-100 px-2 py-0.5 text-xs dark:bg-white/10";
const row = "flex cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm [&::-webkit-details-marker]:hidden";

// The CourtCaptain page's Org types card (lib/platform-org-types): a grid of features by type (how many of each type have
// it), then each type and each feature opening in place.
export default async function OrgTypesBody({ user }: { user: SessionUser }) {
  const m = await orgTypeMap(db, user);
  if (!m) return null;
  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-sm">
          <thead className="text-left text-xs text-zinc-500">
            <tr>
              <th className="py-1 pr-2 font-medium">Feature</th>
              {m.types.map((t) => (
                <th key={t.kind} className="px-1 py-1 text-center font-medium">
                  {t.label}
                  <span className="block font-normal">{t.orgs.length} orgs</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-white/5">
            {m.features.map((f) => (
              <tr key={f.key}>
                <td className="py-1.5 pr-2">
                  <span className="font-medium">{f.name}</span> <span className="text-xs text-zinc-500">{f.price}</span>
                </td>
                {m.types.map((t) => {
                  const n = f.byKind[t.kind]?.length ?? 0;
                  const starts = t.starts.includes(f.key);
                  return (
                    <td key={t.kind} className="px-1 py-1.5 text-center tabular-nums" title={f.byKind[t.kind]?.join(", ")}>
                      {n ? <span className={n === t.orgs.length ? "font-semibold text-emerald-700 dark:text-emerald-400" : ""}>{n}</span> : <span className="text-zinc-300 dark:text-zinc-600">–</span>}
                      {starts && <span className="ml-0.5 text-xs text-thunder-blue dark:text-blue-300">★</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1 text-xs text-zinc-500">Number of that type&apos;s organizations with the feature (green: all of them). ★ a new organization of that type starts with it.</p>
      </div>

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">By type</h3>
        <div className="divide-y divide-zinc-100 dark:divide-white/5">
          {m.types.map((t) => (
            <details key={t.kind} className="group">
              <summary className={row}>
                <span className="font-medium">{t.label}</span>
                <span className="text-xs text-zinc-500">{t.orgs.length} orgs ▾</span>
              </summary>
              <div className="space-y-2 pb-3">
                <p className="text-xs text-zinc-500">Starts with: {t.starts.map((k) => NAME.get(k)).join(", ")}</p>
                {t.orgs.length === 0 && <p className="text-sm text-zinc-500">No organizations of this type yet.</p>}
                <ul className="space-y-1.5">
                  {t.orgs.map((o) => (
                    <li key={o.slug} className="text-sm">
                      <span className="font-medium">{o.name}</span>
                      <span className="mt-0.5 flex flex-wrap gap-1">
                        {o.features.map((k) => (
                          <span key={k} className={chip}>{NAME.get(k)}</span>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          ))}
        </div>
      </section>

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">By feature</h3>
        <div className="divide-y divide-zinc-100 dark:divide-white/5">
          {m.features.map((f) => {
            const total = Object.values(f.byKind).reduce((a, x) => a + (x?.length ?? 0), 0);
            return (
              <details key={f.key} className="group">
                <summary className={row}>
                  <span>
                    <span className="font-medium">{f.name}</span> <span className="text-xs text-zinc-500">{f.price}</span>
                  </span>
                  <span className="text-xs text-zinc-500">{total} orgs ▾</span>
                </summary>
                <div className="space-y-2 pb-3 text-sm">
                  <p className="text-zinc-600 dark:text-zinc-300">{f.about}</p>
                  {f.turnsOn.length > 0 && <p className="text-xs text-zinc-500">Turns on: {f.turnsOn.join(", ")}</p>}
                  {Object.entries(f.byKind).map(([kind, names]) => (
                    <p key={kind}>
                      <span className="text-xs font-medium text-zinc-500">{m.types.find((t) => t.kind === kind)?.label}: </span>
                      {names?.join(", ")}
                    </p>
                  ))}
                  {total === 0 && <p className="text-zinc-500">No organization has it yet.</p>}
                </div>
              </details>
            );
          })}
        </div>
      </section>
    </div>
  );
}
