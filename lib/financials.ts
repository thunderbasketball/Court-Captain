// Financials (SPEC.md section 14, Payments): every money transaction to an organization running programs (Scenic City's
// Leagues), in one list on Home's Financials card, newest first, each with its details: card payments (and what each team
// paid for, the card fee, Stripe's reference), refunds, registrations marked paid by an Owner (a check or cash), invoices
// requested from a cart, and transfer invoices (a Game Day moved to a dearer one) and their payment. With totals: collected
// by card (less refunds), marked paid, refunded, and still owed. Its Owners only.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { pendingInvoices } from "./cart-invoices";
import { isOrgOwner } from "./org-admin";
import { entryLine, planChoice, type Choice, type ProgramOption, type SingleKind } from "./program-options";
import type { Queryable } from "./sql";
import type { StripeApi } from "./stripe/connect";
import { cardPayments } from "./stripe/refunds";
import { easternDate } from "./time";

type Deps = { pool: Pool; now: () => Date; stripe: StripeApi | null };
const dollars = (c: number) => `$${(c / 100).toFixed(2)}`;
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

import type { Txn } from "./financials-kinds";
export { TXN_KINDS, type Txn, type TxnKind } from "./financials-kinds";

export type Financials = {
  txns: Txn[];
  totals: { card: number; marked: number; refunded: number; owed: number; pastDue: number };
  programs: { id: string; name: string }[];
};

export async function financials(deps: Deps, viewer: SessionUser, org: string): Promise<Financials | null> {
  const q = deps.pool;
  if (!(await isOrgOwner(q, viewer.coachId, org))) return null;
  const programs = (
    await q.query<{ id: string; name: string }>("select id::text, name from scenic_programs where org = $1 order by starts_on desc, id desc", [org])
  ).rows;
  const today = easternDate(deps.now());
  const live = deps.stripe?.live ?? false;
  const txns: Txn[] = [];
  const totals = { card: 0, marked: 0, refunded: 0, owed: 0, pastDue: 0 };
  for (const p of programs) {
    // Card payments, and their refunds.
    for (const c of (await cardPayments(q, viewer, p.id, live)) ?? []) {
      const failed = c.status === "failed";
      txns.push({
        key: `card-${c.id}`,
        kind: "card",
        at: c.at.toISOString(),
        cents: c.paidCents,
        title: c.teams.map((t) => t.name).join(", ") || "A payment",
        program: p.name,
        by: c.startedBy,
        status: failed ? `Paid, but not registered: ${c.error ?? "see Stripe"}` : null,
        details: [
          ...(c.org ? [{ label: "Organization", value: c.org }] : []),
          { label: "For", value: c.kind === "invoice" ? "An invoice's balance" : "Registering" },
          ...c.teams.map((t) => ({ label: t.name, value: `${t.what} · ${dollars(t.cents)} · ${t.state === "registered" ? "registered" : t.state}` })),
          ...(c.cardFeeCents ? [{ label: "Card fee", value: dollars(c.cardFeeCents) }] : []),
          { label: "Charged", value: dollars(c.paidCents) },
          ...(c.refundedCents ? [{ label: "Refunded", value: dollars(c.refundedCents) }] : []),
          ...(c.stripe.payment ? [{ label: "Stripe payment", value: c.stripe.payment }] : []),
          ...(c.stripe.card ? [{ label: "Card", value: c.stripe.card }] : []),
          { label: "Payment #", value: c.id },
        ],
        link: c.stripe.url,
      });
      totals.card += c.paidCents;
      for (const [i, f] of c.refunds.entries()) {
        txns.push({
          key: `refund-${c.id}-${i}`,
          kind: "refund",
          at: f.at.toISOString(),
          cents: -f.cents,
          title: c.teams.map((t) => t.name).join(", ") || "A payment",
          program: p.name,
          by: f.by,
          status: null,
          details: [
            { label: "Of payment #", value: `${c.id} (${dollars(c.paidCents)} on ${c.at.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" })})` },
            { label: "Refunded", value: dollars(f.cents) },
            { label: "Stripe refund", value: f.ref },
          ],
          link: c.stripe.url,
        });
        totals.refunded += f.cents;
      }
    }
    // Registrations marked paid by an Owner (not by card): what each registered for, at its price.
    const marked = await q.query<{ team_id: string; team: string; by: string; at: Date; paid_cents: number | null; org: string | null }>(
      `select r.team_id::text, st.name as team, r.paid_set_by as by, r.paid_set_at as at, r.paid_cents, o.name as org
         from scenic_registrations r join scenic_teams st on st.id = r.team_id
         left join org_teams ot on ot.id = st.org_team_id left join organizations o on o.slug = coalesce(ot.org, case when st.thunder_team_id is not null then 'thunder' end)
        where r.program_id = $1 and r.paid and r.paid_set_by is not null and r.paid_set_by <> 'Card (Stripe)' and r.paid_set_at is not null
        order by r.paid_set_at desc`,
      [p.id],
    );
    const price = await pricesOf(q, p.id);
    // What transfer invoices added to a team's price (paid or not): not part of what was marked paid.
    const added = new Map(
      (await q.query<{ team_id: string; cents: number }>("select team_id::text, sum(owed_cents)::int as cents from registration_transfers where program_id = $1 group by team_id", [p.id])).rows.map((r) => [r.team_id, r.cents]),
    );
    for (const m of marked.rows) {
      const entry = price(m.team_id);
      const cents = Math.max(0, (entry?.feeCents ?? m.paid_cents ?? 0) - (added.get(m.team_id) ?? 0));
      txns.push({
        key: `marked-${p.id}-${m.team_id}`,
        kind: "marked",
        at: m.at.toISOString(),
        cents,
        title: m.team,
        program: p.name,
        by: m.by,
        status: null,
        details: [
          ...(m.org ? [{ label: "Organization", value: m.org }] : []),
          ...(entry ? [{ label: "For", value: entryLine(entry) }] : []),
          { label: "Amount", value: dollars(cents) },
          { label: "How", value: `Marked paid by ${m.by} (check, cash or other)` },
        ],
        link: null,
      });
      totals.marked += cents;
    }
    // Invoices requested from a cart, still pending (paid ones show as their card payment or marked paid).
    for (const r of await pendingInvoices(deps, viewer, { programId: p.id })) {
      if (r.state !== "PENDING") continue;
      txns.push({
        key: `requested-${r.id}`,
        kind: "requested",
        at: r.requestedAt.toISOString(),
        cents: r.cents,
        title: r.orgName,
        program: p.name,
        by: r.requestedBy,
        status: `Pending · pay by ${day(r.due)}`,
        details: [
          { label: "Invoice #", value: r.id },
          ...r.lines.map((l) => ({ label: l.team, value: `${l.adding ? "Adding: " : ""}${l.what} · ${dollars(l.cents)}` })),
          { label: "Total", value: dollars(r.cents) },
        ],
        link: null,
      });
      totals.owed += r.cents;
    }
    // Transfer invoices, and when they were paid.
    const tr = await q.query<{ id: string; team: string; from: string; to: string; to_games: number; from_cents: number; to_cents: number; owed: number; by: string; at: Date; paid_by: string | null; paid_at: Date | null; emailed: string[] }>(
      `select t.id::text, st.name as team, t.from_day::text as from, t.to_day::text as to, t.to_games, t.from_cents, t.to_cents, t.owed_cents as owed,
              t.moved_by as by, t.moved_at as at, t.paid_by, t.paid_at, t.emailed_to as emailed
         from registration_transfers t join scenic_teams st on st.id = t.team_id where t.program_id = $1 and t.owed_cents > 0`,
      [p.id],
    );
    for (const t of tr.rows) {
      const details = [
        { label: "Invoice", value: `T${t.id}` },
        { label: "Moved", value: `${day(t.from)} (${dollars(t.from_cents)}) → ${day(t.to)}, ${t.to_games === 2 ? "2 games" : "1 game"} (${dollars(t.to_cents)})` },
        { label: "Owed", value: dollars(t.owed) },
        ...(t.emailed.length ? [{ label: "Emailed", value: t.emailed.join(", ") }] : []),
      ];
      txns.push({ key: `transfer-${t.id}`, kind: "transfer", at: t.at.toISOString(), cents: t.owed, title: t.team, program: p.name, by: t.by, status: t.paid_by ? "Paid" : "Unpaid", details, link: null });
      if (t.paid_by && t.paid_at) {
        txns.push({ key: `transfer-paid-${t.id}`, kind: "transfer-paid", at: t.paid_at.toISOString(), cents: t.owed, title: t.team, program: p.name, by: t.paid_by, status: null, details, link: null });
        totals.marked += t.owed;
      } else totals.owed += t.owed;
    }
    // Still owed: every registered team not paid (or paid before more was added), at its price; past due: Pay later, after its date.
    const unpaid = await q.query<{ team_id: string; paid_cents: number | null; due: string | null }>(
      `select team_id::text, paid_cents, pay_later_due::text as due from scenic_registrations
        where program_id = $1 and not paid and removed_by is null`,
      [p.id],
    );
    for (const u of unpaid.rows) {
      const left = Math.max(0, (price(u.team_id)?.feeCents ?? 0) - (u.paid_cents ?? 0));
      totals.owed += left;
      if (left && u.due && u.due < today) totals.pastDue++;
    }
  }
  txns.sort((a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
  return { txns, totals, programs };
}

// Every registered team's choice and price in a program, read at once (a League's options; an organization's own ALL Season
// price). `price(teamId)`: what it registered for and its fee (null: not registered, or its choice no longer fits).
async function pricesOf(q: Pick<Queryable, "query">, programId: string) {
  const [opts, dates, own, regs] = await Promise.all([
    q.query<ProgramOption>(`select kind, fee_cents as "feeCents" from scenic_program_options where program_id = $1`, [programId]),
    q.query<{ day: string }>(
      `select g.day::text from program_game_days pg join game_days g on g.id = pg.game_day_id where pg.program_id = $1 and pg.kind = 'game' order by g.day`,
      [programId],
    ),
    q.query<{ org: string; cents: number }>(
      `select t.org, g.all_season_cents as cents from scenic_program_org_terms t join scenic_price_groups g on g.id = t.group_id
        where t.program_id = $1 and g.all_season_cents is not null`,
      [programId],
    ),
    q.query<{ team_id: string; all_season: boolean; org: string | null; days: { date: string; kind: SingleKind }[] }>(
      `select r.team_id::text, r.all_season, coalesce(ot.org, case when st.thunder_team_id is not null then 'thunder' end) as org,
              coalesce((select json_agg(json_build_object('date', g.day::text, 'kind', d.kind) order by g.day, d.kind)
                          from scenic_registration_days d join game_days g on g.id = d.game_day_id
                         where d.program_id = r.program_id and d.team_id = r.team_id), '[]') as days
         from scenic_registrations r join scenic_teams st on st.id = r.team_id left join org_teams ot on ot.id = st.org_team_id
        where r.program_id = $1`,
      [programId],
    ),
  ]);
  const gameDates = dates.rows.map((r) => r.day);
  const ownPrice = new Map(own.rows.map((r) => [r.org, r.cents]));
  const byTeam = new Map(regs.rows.map((r) => [r.team_id, r]));
  return (teamId: string) => {
    const r = byTeam.get(teamId);
    if (!r) return null;
    const mine = r.org ? ownPrice.get(r.org) : undefined;
    const options = opts.rows.map((o) => (mine !== undefined && o.kind === "all_season" ? { ...o, feeCents: mine } : o));
    const choice: Choice = { allSeason: r.all_season, days: r.days };
    const plan = planChoice(options, gameDates, { allSeason: false, days: [] }, choice);
    return "error" in plan ? null : { ...choice, ...plan.result };
  };
}
