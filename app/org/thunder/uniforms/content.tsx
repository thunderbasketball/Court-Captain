import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, devBypass } from "@/lib/auth/server";
import { requireFeature } from "@/lib/features-server";
import { hasFeature } from "@/lib/features";
import { db } from "@/lib/db";
import { SIZES, jerseyName, listUniformOrders, newDesignByTeam, teamPrograms, type UniformOrder } from "@/lib/uniforms";
import AppHeader from "../../../AppHeader";
import { GroupCard, PageTitle, genderTint } from "../../../ui";
import { hasArea } from "@/lib/org-admin";
import { pastOrders, vendorView, type VendorRow } from "@/lib/uniform-vendor";
import SubCard from "../../../SubCard";
import HowUniformsWork from "./HowUniformsWork";
import { TZ } from "@/lib/time";
import { CancelOrder, SendToVendor, VendorSettings } from "./VendorPanel";
import { PastOrderSearch, UniformSearch, type UniformHit } from "./UniformSearch";
import OrderSpares, { WaitingSpares } from "./OrderSpares";
import OrderForPlayer from "./OrderForPlayer";
import { dupLabel, orgDuplicates } from "@/lib/duplicate-numbers";
import { SPARE_ITEMS, orderCounts, spareCount, type Spare } from "@/lib/spare-items";

import { PageFrame } from "../../../ui";

const missing = <span className="font-medium text-red-600 dark:text-red-400">—</span>;

// Director (view only; coaches set these): uniforms to order. Every rostered player who ordered one, by team: jersey name, number, size.
export async function UniformsContent({
  embedded = false,
}: {
  embedded?: boolean; // inside a Home card: no header or page frame, and never sends you away
} = {}) {
  const user = await currentUser();
  if (!user) redirect(devBypass ? "/dev-login" : "/login");
  if (embedded) {
    if (!(await hasFeature(db, "thunder", "uniforms"))) return null;
  } else await requireFeature("thunder", "uniforms");
  if (!hasArea(user, "uniforms")) {
    if (embedded) return null;
    redirect("/");
  }

  const [rows, vendor, past, gaps, dups, design, programs] = await Promise.all([
    listUniformOrders({ pool: db, now: () => new Date() }, user),
    vendorView({ pool: db }, user),
    pastOrders({ pool: db }, user),
    // Why the card is red: any rostered player missing a number (everyone needs one, even with an old uniform), or a size
    // when they ordered (lib/director-alerts.ts), by team.
    db.query<{ id: string; name: string; numbers: number; sizes: number }>(
      `select t.id::text, t.name,
              count(*) filter (where u.number is null)::int as numbers,
              count(*) filter (where (coalesce(g.uniform_needed, false) or u.needs_uniform_at is not null) and u.size is null)::int as sizes
         from team_players p join teams t on t.id = p.team_id
         left join registrations g on g.registrant_id = p.registrant_id
         left join team_uniforms u on u.team_id = p.team_id and u.registrant_id = p.registrant_id
        where u.number is null or ((coalesce(g.uniform_needed, false) or u.needs_uniform_at is not null) and u.size is null)
        group by t.id, t.name, t.grade_sort order by t.grade_sort, lower(t.name)`,
    ),
    orgDuplicates(db, "thunder"), // two players with one number
    newDesignByTeam(db), // haven't ordered since the New uniform design date (CourtUniforms)
    teamPrograms(db), // each team's Program: every list is grouped by Program (Earl, Dec 24)
  ]);
  // Every past order's lines, for the 🔍 search and the box at the top of Past orders.
  const pastHits = (past ?? []).flatMap((o) =>
    o.players.map(
      (p): UniformHit => ({
        key: `o-${o.orderNo}-${p.teamId}-${p.registrantId}`,
        name: p.name,
        player: p.player,
        team: p.team,
        number: p.number,
        size: p.size,
        where: `${o.program} · Order #${o.orderNo}${o.cancelled ? " (cancelled)" : ""}`,
      }),
    ),
  );
  // A list in sections by its teams' Program (Season), earliest first.
  const byProgram = <T,>(list: T[], team: (x: T) => string) => {
    const m = new Map<string, { name: string; order: number; items: T[] }>();
    for (const x of list) {
      const p = programs.get(team(x)) ?? { name: "No season", order: 0 };
      const g = m.get(p.name) ?? m.set(p.name, { ...p, items: [] }).get(p.name)!;
      g.items.push(x);
    }
    return [...m.values()].sort((a, b) => a.order - b.order);
  };
  const designOn = design
    ? new Date(`${design.designDate}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    : "";
  const designTotal = design?.teams.reduce((n, t) => n + t.players, 0) ?? 0;
  // The newest order each player went in, as sent (a player changed since then goes in the next order).
  // An order for a team they've left counts on their team now (lib/uniform-order).
  const sentIn = new Map<string, { orderNo: string; number: string | null; size: string | null; team: string | null }>();
  const teamsOf = new Map<string, Set<string>>();
  for (const r of rows) teamsOf.set(r.registrantId, (teamsOf.get(r.registrantId) ?? new Set()).add(r.teamId));
  for (const o of (past ?? []).filter((o) => !o.cancelled))
    for (const p of o.players)
      for (const teamId of teamsOf.get(p.registrantId)?.has(p.teamId) ? [p.teamId] : (teamsOf.get(p.registrantId) ?? []))
        if (!sentIn.has(`${teamId}-${p.registrantId}`))
          sentIn.set(`${teamId}-${p.registrantId}`, { orderNo: o.orderNo, number: p.number, size: p.size, team: teamId === p.teamId ? null : p.team });
  const orderLabel = (r: { teamId: string; registrantId: string; number: string | null; size: string | null }) => {
    const o = sentIn.get(`${r.teamId}-${r.registrantId}`);
    if (!o) return "Not sent yet";
    return o.number === r.number && o.size === r.size ? `Order #${o.orderNo}${o.team ? ` (for ${o.team})` : ""}` : `Changed since order #${o.orderNo} · goes in the next order`;
  };

  return (
    <>
      {!embedded && <AppHeader user={user} tab="uniforms" context="director" />}
      <PageFrame embedded={embedded} className="mx-auto w-full max-w-md flex-1 px-4 py-6">
        <PageTitle title="Uniforms" subtitle={`${rows.length} ordered by rostered players`} />
        {dups.length > 0 && (
          <div className="mb-4 space-y-1 rounded-xl bg-red-50 p-3 text-sm text-red-800 ring-1 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30">
            <p className="font-semibold">Duplicate numbers (two players on a team):</p>
            {byProgram(dups, (d) => d.id).map((g) => (
              <div key={g.name}>
                <ProgramLabel name={g.name} />
                <ul className="space-y-0.5">
                  {g.items.map((d) => (
                    <li key={d.id}>
                      <Link href={`/org/thunder/teams/${d.id}?tab=uniforms`} className="font-medium underline">
                        {d.name}
                      </Link>
                      : {dupLabel(d.numbers)}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
        {design && designTotal > 0 && (
          <div className="mb-4 space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30">
            <p className="font-semibold">
              New design ({designOn}): {designTotal} {designTotal === 1 ? "player hasn't" : "players haven't"} ordered since
            </p>
            {byProgram(design.teams, (t) => t.id).map((g) => (
              <div key={g.name}>
                <ProgramLabel name={`${g.name}: ${g.items.reduce((n, t) => n + t.players, 0)}`} />
                <ul className="space-y-0.5">
                  {g.items.map((t) => (
                    <li key={t.id}>
                      <Link href={`/org/thunder/teams/${t.id}?tab=uniforms`} className="font-medium underline">
                        {t.name}
                      </Link>
                      : {t.players}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p className="text-xs">On the team&apos;s Uniforms, tap Ask the parent to order: parents order and pay in 👪 My family.</p>
          </div>
        )}
        {gaps.rows.length > 0 && (
          <div className="mb-4 space-y-1 rounded-xl bg-red-50 p-3 text-sm text-red-800 ring-1 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30">
            <p className="font-semibold">Still needed (why this card is red):</p>
            {byProgram(gaps.rows, (x) => x.id).map((pg) => (
              <div key={pg.name}>
                <ProgramLabel name={pg.name} />
            <ul className="space-y-0.5">
              {pg.items.map((g) => (
                <li key={g.id}>
                  <Link href={`/org/thunder/teams/${g.id}`} className="font-medium underline">
                    {g.name}
                  </Link>
                  {": "}
                  {[
                    g.numbers ? `${g.numbers} player${g.numbers === 1 ? "" : "s"} with no number` : null,
                    g.sizes ? `${g.sizes} with no size` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </li>
              ))}
            </ul>
              </div>
            ))}
            <p className="text-xs">Every player needs a number, even one who didn&apos;t order a new uniform. Set them on the team&apos;s Uniforms.</p>
          </div>
        )}
        {vendor && (
          <>
            {/* The gear (top right of the card) opens the vendor's email and Cc here; the 🔍 the search. */}
            <VendorSettings email={vendor.email} cc={vendor.cc} setBy={vendor.setBy} />
            <UniformSearch
              hits={[
                ...rows.map(
                  (r): UniformHit => ({
                    key: `c-${r.teamId}-${r.registrantId}`,
                    name: jerseyName(r.lastName),
                    player: `${r.firstName} ${r.lastName}`.trim(),
                    team: r.team,
                    number: r.number,
                    size: r.size,
                    where: `Current · ${orderLabel(r)}`,
                  }),
                ),
                ...pastHits,
              ]}
            />
            <section className="mb-4 space-y-2 rounded-xl p-3 text-sm ring-1 ring-zinc-950/10 dark:ring-white/10">
              <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 font-semibold">
                Uniform vendor{vendor.email ? <span className="font-normal text-zinc-500"> · {vendor.email}</span> : null}
                {vendor.cc.length > 0 && <span className="font-normal text-zinc-500"> · Cc {vendor.cc.length}</span>}
              </p>
              {vendor.email && !user.actingBy && (
                <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
                  <OrderForPlayer />
                  <OrderSpares />
                </span>
              )}
              </div>
              <div className="space-y-2">
                <VendorList
                  title="New to send"
                  rows={vendor.ready}
                  byProgram={byProgram}
                  note="Ready: they have a number and a size and haven't gone to the vendor yet. The next Email the vendor sends these."
                  empty="Nobody new to send."
                />
                <SubCard title="Already sent" count={vendor.sent.length}>
                  <div className="space-y-2 text-xs">
                    <p className="text-zinc-500">
                      Already on an order sent to the vendor, with this number and size, by order (newest first). If one changes, the player moves back to New to send.
                    </p>
                    {vendor.sent.length === 0 && <p className="text-zinc-500">Nobody sent yet.</p>}
                    {[...new Map(vendor.sent.map((r) => [r.orderNo, r.sentAt])).entries()]
                      .sort((a, b) => b[1].getTime() - a[1].getTime() || b[0].localeCompare(a[0]))
                      .map(([orderNo, sentAt]) => {
                        const rows = vendor.sent.filter((r) => r.orderNo === orderNo);
                        return (
                          <VendorList
                            key={orderNo}
                            title={`Order #${orderNo} · ${sentAt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: TZ })}`}
                            rows={rows}
                            byProgram={byProgram}
                            note=""
                            empty=""
                          />
                        );
                      })}
                  </div>
                </SubCard>
                {vendor.held.length > 0 && (
                  <VendorList
                    title="Held back"
                    warn
                    rows={vendor.held}
                    byProgram={byProgram}
                    note="Not sent until it's fixed: each is missing a number or a size, or has a number another player on the team has. Fix it on the team's Uniforms card and they move to New to send."
                    empty=""
                  />
                )}
              </div>
              {vendor.last && (
                <p className="text-xs text-zinc-500">
                  Last order #{vendor.last.orderNo}: {vendor.last.counts}
                  {vendor.last.everyone ? " (everyone)" : ""} to {vendor.last.to}, sent by {vendor.last.sentBy} on{" "}
                  {vendor.last.sentAt.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ })}
                </p>
              )}
              <WaitingSpares spares={vendor.spares} canEdit={!user.actingBy} />
              <SendToVendor
                programs={vendor.programs /* earliest Program first, as the order rows are */}
                spares={spareCount(vendor.spares)}
                hasVendor={!!vendor.email}
              />
            </section>
            <div className="mb-4">
              <HowUniformsWork />
            </div>
            {past && past.length > 0 && (
              <div className="mb-4">
                <SubCard title="Past orders" count={past.length}>
                  <PastOrderSearch hits={pastHits} />
                  <div className="space-y-3">
                    {[...new Set([...past].sort((a, b) => b.programOrder - a.programOrder).map((o) => o.program))].map((name) => (
                    <div key={name} className="space-y-2">
                    <ProgramLabel name={name} />
                    {past.filter((o) => o.program === name).map((o) => (
                      <SubCard
                        key={o.orderNo}
                        title={`#${o.orderNo}`}
                        count={`${orderCounts(o.players.length, spareCount(o.spares))}${o.cancelled ? " · Cancelled" : ""}`}
                      >
                        {o.broughtIn ? (
                          <p className="mb-2 text-xs text-zinc-500">
                            Ordered {o.sentAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ })}, before the app sent orders.
                            Brought in from the order files by {o.sentBy}. These players have the new style.
                          </p>
                        ) : (
                        <p className="mb-2 text-xs text-zinc-500">
                          Sent by {o.sentBy} on{" "}
                          {o.sentAt.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ })} to {o.to}
                          {o.cc.length ? `, Cc ${o.cc.join(", ")}` : ""}
                          {o.everyone ? " · everyone" : ""}
                        </p>
                        )}
                        {o.cancelled && (
                          <p className="mb-2 text-xs font-medium text-red-600 dark:text-red-400">
                            Cancelled by {o.cancelled.by} on{" "}
                            {o.cancelled.at.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ })}
                          </p>
                        )}
                        {o.canCancel && (
                          <div className="mb-3">
                            <CancelOrder orderNo={o.orderNo} to={o.to} />
                          </div>
                        )}
                        {o.players.length > 0 && <OrderRows players={o.players} />}
                        {o.spares.length > 0 && <SpareRows rows={o.spares} />}
                      </SubCard>
                    ))}
                    </div>
                    ))}
                  </div>
                </SubCard>
              </div>
            )}
          </>
        )}
        {!rows.length && <p className="text-sm text-zinc-500">No rostered player has ordered a uniform yet.</p>}
        {byProgram(rows, (r) => r.teamId).map((g) => {
          const teams = new Map<string, UniformOrder[]>();
          for (const r of g.items) teams.set(r.teamId, [...(teams.get(r.teamId) ?? []), r]);
          const bySize = SIZES.map((sz) => [sz, g.items.filter((r) => r.size === sz).length] as const).filter(([, n]) => n > 0);
          const noSize = g.items.filter((r) => !r.size).length;
          return (
            <section key={g.name} className="mb-5 space-y-3">
              <h3 className="text-sm font-bold">
                {g.name} <span className="font-normal text-zinc-500">· {g.items.length} ordered</span>
              </h3>
              <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm tabular-nums text-zinc-600 dark:text-zinc-300">
                {bySize.map(([sz, n]) => (
                  <span key={sz}>
                    <span className="font-semibold">{sz}</span> {n}
                  </span>
                ))}
                {noSize > 0 && <span className="font-medium text-red-600 dark:text-red-400">No size yet {noSize}</span>}
                {g.items.some((r) => r.late) && (
                  <span className="text-zinc-500">
                    <span className="text-amber-600 dark:text-amber-400">✱</span> added after registration {g.items.filter((r) => r.late).length}
                  </span>
                )}
              </p>
              {[...teams].map(([teamId, list]) => (
                <GroupCard key={teamId} title={list[0].team} count={list.length}>
                  {list.map((r) => (
                    <li key={r.registrantId} className="grid grid-cols-[1fr_3rem_3rem] items-center gap-2 px-4 py-2 text-sm">
                      <span className="min-w-0 truncate font-semibold tracking-wide">
                        {jerseyName(r.lastName)}
                        {r.late && (
                          <span title="Added after registration" className="ml-1 font-normal text-amber-600 dark:text-amber-400">
                            ✱
                          </span>
                        )}
                        {vendor && <span className="block text-xs font-normal tracking-normal text-zinc-500">{orderLabel(r)}</span>}
                      </span>
                      <span className="text-right tabular-nums">{r.number ? `#${r.number}` : missing}</span>
                      <span className="text-right">{r.size ?? missing}</span>
                    </li>
                  ))}
                </GroupCard>
              ))}
            </section>
          );
        })}
      </PageFrame>
    </>
  );
}

// A spares order as sent: each kind, with its numbers and sizes.
function SpareRows({ rows }: { rows: Spare[] }) {
  return (
    <div className="space-y-3 text-sm">
      {SPARE_ITEMS.filter((i) => rows.some((r) => r.item === i.key)).map((i) => (
        <div key={i.key}>
          <p className="mt-3 mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Spare {i.many}</p>
          <ul className="grid gap-x-6 rounded-lg p-2 ring-1 ring-zinc-950/10 sm:grid-cols-3 dark:ring-white/10">
            {rows
              .filter((r) => r.item === i.key)
              .map((r, n) => (
                <li key={n} className="flex justify-between gap-3 py-0.5 tabular-nums">
                  <span className="font-medium">{r.item === "shorts" ? r.size : `#${r.number}`}</span>
                  <span>{r.item === "shorts" ? `× ${r.qty}` : r.size}</span>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// One past order's players as sent: GIRLS then BOYS, each team's players by jersey number.
function OrderRows({ players }: { players: VendorRow[] }) {
  return (
    <div className="space-y-3 text-sm">
      {["Girls", "Boys"].map((g) => {
        const list = players.filter((p) => p.gender === g);
        if (!list.length) return null;
        return (
          <div key={g}>
            <p className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{g}</p>
            <ul className={`divide-y divide-zinc-100 rounded-lg ring-1 dark:divide-white/5 ${genderTint(g) ?? ""}`}>
              {list.map((p) => (
                <li key={`${p.teamId}-${p.registrantId}`} className="grid grid-cols-[6rem_1fr_3rem_3rem] items-center gap-2 px-3 py-1.5">
                  <span className="truncate text-zinc-500">{p.team}</span>
                  <span className="truncate font-semibold tracking-wide">{p.name}</span>
                  <span className="text-right tabular-nums">#{p.number}</span>
                  <span className="text-right">{p.size}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

// One of the vendor counts as a card that opens to its players, by Program then team (Earl, Dec 31).
function VendorList({
  title,
  rows,
  note,
  empty,
  warn = false,
  byProgram,
}: {
  title: string;
  rows: (VendorRow & { missing?: string })[];
  note: string;
  empty: string;
  warn?: boolean;
  byProgram: <T>(list: T[], team: (x: T) => string) => { name: string; items: T[] }[];
}) {
  return (
    <SubCard title={title} count={rows.length} warn={warn && rows.length > 0}>
      <div className="space-y-1 text-xs">
        {note && <p className="text-zinc-500">{note}</p>}
        {rows.length === 0 ? (
          <p className="text-zinc-500">{empty}</p>
        ) : (
          byProgram(rows, (r) => r.teamId).map((g) => (
            <div key={g.name}>
              <ProgramLabel name={g.name} />
              <ul className="space-y-0.5">
                {g.items.map((r) => (
                  <li key={`${r.teamId}-${r.registrantId}`} className={r.missing ? "text-amber-700 dark:text-amber-400" : ""}>
                    {r.team} · {r.name}
                    {r.missing ? `: ${r.missing}` : ` · #${r.number ?? "?"} · ${r.size ?? "?"}`}
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
    </SubCard>
  );
}

// A Program's name over its part of a list (Earl, Dec 24: Home → Uniforms grouped by Program).
function ProgramLabel({ name }: { name: string }) {
  return <p className="mt-1 text-xs font-semibold tracking-wide uppercase opacity-80">{name}</p>;
}
