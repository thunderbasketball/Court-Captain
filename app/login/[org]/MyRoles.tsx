import Link from "next/link";
import type { RoleCard } from "@/lib/my-roles";
import MarkSeen from "../../my-roles/MarkSeen";

const DOT = { red: "bg-red-500", amber: "bg-amber-500", green: "bg-emerald-500" } as const;

// My Roles (lib/my-roles.ts): under My teams, a card for each organization where the person holds a role (the one being
// viewed first), naming the roles, then what's waiting for them (red first). Each line opens right there to its details
// (one open at a time), with a link to act at its bottom. New registrations: a green $ badge with their number; opening
// that line clears it.
export default function MyRoles({ cards }: { cards: RoleCard[] }) {
  return (
    <section className="mt-4 space-y-2">
      <h2 className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">My roles</h2>
      <ul className="space-y-2">
        {cards.map((c) => {
          const money = c.items.reduce((n, i) => n + (i.money ?? 0), 0);
          return (
            <li key={c.org} className="rounded-2xl bg-indigo-50/70 p-3 ring-1 ring-indigo-200 dark:bg-indigo-500/10 dark:ring-indigo-400/30">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold text-zinc-900 dark:text-zinc-50">{c.name}</h3>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {c.roles.map((r) => (
                      <span key={r} className="rounded-full bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                        {r}
                      </span>
                    ))}
                  </div>
                </div>
                {money > 0 && <MoneyBadge n={money} />}
              </div>
              {c.items.length ? (
                <div className="mt-2 space-y-1">
                  {c.items.map((i) => (
                    <details key={i.key} name="my-roles" className="group/r rounded-lg bg-white ring-1 ring-zinc-950/5 dark:bg-zinc-900 dark:ring-white/10">
                      <summary className="flex cursor-pointer list-none items-start gap-2 px-2.5 py-1.5 text-sm text-zinc-800 dark:text-zinc-100 [&::-webkit-details-marker]:hidden">
                        <span className={`mt-1.5 size-2 shrink-0 rounded-full ${DOT[i.tone]}`} aria-hidden />
                        <span className="min-w-0 flex-1">{i.text}</span>
                        <span className="shrink-0 text-zinc-400 transition-transform group-open/r:rotate-90" aria-hidden>
                          ›
                        </span>
                      </summary>
                      <div className="border-t border-zinc-950/5 px-2.5 py-2 dark:border-white/10">
                        {i.seen && <MarkSeen org={i.seen} />}
                        <ul className="space-y-1.5">
                          {i.details.map((d, n) => (
                            <li key={n} className="text-sm">
                              <span className="font-medium text-zinc-800 dark:text-zinc-100">{d.main}</span>
                              {d.sub && <span className="block text-xs text-zinc-500">{d.sub}</span>}
                            </li>
                          ))}
                        </ul>
                        {!!i.more && <p className="mt-1.5 text-xs text-zinc-500">and {i.more} more</p>}
                        {i.link && (
                          <Link href={i.link.href} className="mt-2 inline-block text-xs font-semibold text-indigo-700 hover:underline dark:text-indigo-300">
                            {i.link.label} →
                          </Link>
                        )}
                      </div>
                    </details>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-300">✓ Nothing waiting</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// A green $ with how many new registrations, like an app's badge.
export function MoneyBadge({ n }: { n: number }) {
  return (
    <span className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-base font-bold text-white shadow-sm" title={`${n} new registration${n === 1 ? "" : "s"}`}>
      $
      <span className="absolute -top-1.5 -right-1.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] leading-5 font-bold text-white ring-2 ring-white dark:ring-zinc-900">{n > 99 ? "99+" : n}</span>
    </span>
  );
}
