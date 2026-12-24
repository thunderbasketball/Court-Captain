// Spring rosters, step 3 part 2 (Earl, Dec 22): a payment plan's monthly payments. A job (netlify/functions/fee-payments,
// every 15 minutes) emails the parents 3 days before each payment and, from 9 AM Eastern, charges each payment due to
// the saved card on Thunder's Stripe account. Declined: tried again 3 days later, then 7 days after that (3 tries in
// all); each time the parents get a Pay now link and Thunder's Directors of Programs an email. A Pay now (the parent,
// in 👪 My family) is never retried by itself. Parents may delay a payment once, up to 7 days, and pay the balance any
// time (lib/player-fees). Directors see Failed, Late, Due soon and Delayed payments on Home's 💳 Fee payments card.
// Nothing happens to the player by itself: that's the Director's call.
import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { hasArea } from "./org-admin";
import { dayWords, expiryWarning, nextDue, offerEmails, payWhat, sendReceipt, type Receipt } from "./player-fees";
import { expiresOn } from "./fee-split";
import { PARENT_SQL, cellOf, money } from "./roster-offers";
import { withTx, type Queryable } from "./sql";
import type { StripeApi } from "./stripe/connect";
import { easternDate, localParts } from "./time";

type Deps = { pool: Pool; stripe: StripeApi | null; now: () => Date; send?: (m: Mail) => Promise<void>; appUrl?: string };
type Q = Pick<Queryable, "query">;
type Result<T = object> = ({ ok: true } & T) | { ok: false; message: string };

export const REMIND_DAYS = 3;
export const DELAY_DAYS = 7;
export const MAX_TRIES = 3;
export const CHARGE_HOUR = 9; // Eastern: charges from 9 AM
const RETRY_AFTER = [3, 7]; // days: after the 1st declined try, then after the 2nd
const PER_RUN = 10; // charges per run (each run has seconds, not minutes)
const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,18}$/.test(v);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
export const addDays = (iso: string, n: number) => {
  const t = new Date(`${iso}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
const site = (deps: Pick<Deps, "appUrl">) => (deps.appUrl || "http://localhost:3000").replace(/\/+$/, "");

// Thunder's Directors of Programs (Teams), for failed-charge emails; its Owners when it has none.
async function directorEmails(q: Q): Promise<string[]> {
  const r = await q.query<{ email: string }>(
    `select distinct coalesce(u.verified_email, u.email) as email from users u
      where coalesce(u.verified_email, u.email) is not null
        and ((has_role(u.coach_id, 'thunder', 'Director')
              and exists (select 1 from active_director_areas a where a.coach_id = u.coach_id and a.org = 'thunder' and a.area = 'teams'))
          or (not exists (select 1 from active_director_areas a where a.org = 'thunder' and a.area = 'teams')
              and has_role(u.coach_id, 'thunder', 'Owner')))
      order by 1`,
  );
  return r.rows.map((x) => x.email);
}

async function mail(deps: Deps, to: string[], subject: string, lines: string[]) {
  if (!deps.send || !to.length) return;
  try {
    await deps.send({ to: to[0], cc: to.slice(1), subject, text: [...lines, "", "Thunder Basketball"].join("\n") });
  } catch (e) {
    console.error(`Fee email failed (${subject}):`, e);
  }
}

type Due = {
  id: string;
  offer_id: string;
  number: number;
  of_payments: number;
  cents: number;
  card_fee_cents: number;
  due_on: string;
  tries: number;
  customer: string | null;
  payment_method: string | null;
  account_id: string | null;
  player: string;
  team: string;
  level: string | null;
};
const DUE_SQL = `
  select p.id::text, p.offer_id::text, p.number, p.of_payments, p.cents, p.card_fee_cents, to_char(p.due_on, 'YYYY-MM-DD') as due_on,
         p.tries, p.customer, p.payment_method, p.account_id, s.first_name || ' ' || s.last_name as player, t.name as team,
         o.fee_name as level
    from player_payments p join roster_offers o on o.id = p.offer_id join tryout_signups s on s.id = o.signup_id join teams t on t.id = o.team_id`;

export type JobResult = { reminded: number; charged: number; declined: number };

// One run of the job: reminders, then (from 9 AM Eastern) the charges due today.
export async function runFeeJob(deps: Deps): Promise<JobResult> {
  const now = deps.now();
  const today = easternDate(now);
  const out: JobResult = { reminded: 0, charged: 0, declined: 0 };

  // Reminders: 3 days before (or fewer, for a payment delayed or made close), once each.
  const soon = await deps.pool.query<Due>(
    `${DUE_SQL} where p.status = 'scheduled' and p.reminded_on is null and p.due_on > $1::date and p.due_on <= $2::date order by p.due_on, p.id`,
    [today, addDays(today, REMIND_DAYS)],
  );
  for (const d of soon.rows) {
    const claimed = await deps.pool.query("update player_payments set reminded_on = $2 where id = $1 and reminded_on is null", [d.id, today]);
    if (!claimed.rowCount) continue;
    out.reminded++;
    await mail(deps, await offerEmails(deps.pool, d.offer_id), `Coming up: ${d.player}'s payment for ${d.team}`, [
      `${payWhat(d.number, d.of_payments)} for ${d.player} on ${d.team}: ${money(d.cents)}${d.card_fee_cents ? ` + ${money(d.card_fee_cents)} card fee` : ""}.`,
      `It's charged to your saved card on ${dayWords(d.due_on)}.`,
      ...((w) => (w ? ["", w] : []))(await expiryWarning(deps.pool, d.offer_id)),
      "",
      `Need more time? Delay it up to ${DELAY_DAYS} days, change your card, or pay the balance, in 👪 My family: ${site(deps)}/`,
    ]);
  }

  if (!deps.stripe?.chargeSaved || localParts(now).hour < CHARGE_HOUR) return out;
  const stripe = deps.stripe;
  // Due today (or missed), and declined ones whose next try has come; on this Stripe mode's account (the live site
  // charges live payments only). Skipped while a parent has a Pay now or Pay the balance open (the last hour).
  const due = await deps.pool.query<{ id: string }>(
    `select p.id::text from player_payments p
      where p.livemode = $3 and ((p.status = 'scheduled' and p.due_on <= $1::date) or (p.status = 'failed' and p.next_try_on <= $1::date))
        and not exists (select 1 from player_payments x where x.offer_id = p.offer_id and x.status = 'pending' and x.kind in ('due', 'balance')
                          and x.started_at > $2::timestamptz - interval '1 hour')
      order by p.due_on, p.id limit ${PER_RUN}`,
    [today, now, stripe.live],
  );
  for (const { id } of due.rows) {
    const r = await chargeOne(deps, stripe, id, today);
    if (r === "paid") out.charged++;
    else if (r === "declined") out.declined++;
  }
  return out;
}

// Charges one payment (in its own transaction, the row locked so two runs can't charge it). The Stripe key holds the
// payment and its try number: the same try is never charged twice.
async function chargeOne(deps: Deps, stripe: StripeApi, id: string, today: string): Promise<"paid" | "declined" | "skipped"> {
  const done = await withTx(deps.pool, async (q) => {
    const d = (
      await q.query<Due>(
        `${DUE_SQL} where p.id = $1 and ((p.status = 'scheduled' and p.due_on <= $2::date) or (p.status = 'failed' and p.next_try_on <= $2::date))
         for update of p skip locked`,
        [id, today],
      )
    ).rows[0];
    if (!d) return null;
    const tries = d.tries + 1;
    const r =
      d.customer && d.payment_method && d.account_id
        ? await stripe.chargeSaved!({
            account: d.account_id,
            customer: d.customer,
            paymentMethod: d.payment_method,
            cents: d.cents + d.card_fee_cents,
            ref: d.id,
            description: `${d.team}${d.level ? ` · ${d.level}` : ""} · ${d.player} · fee, payment ${d.number} of ${d.of_payments}`,
            key: `cc-pp-${d.id}-try-${tries}`,
            statementSuffix: d.level,
          })
        : { ok: false as const, message: "No saved card." };
    if (r.ok) {
      await q.query(
        `update player_payments set status = 'paid', paid_at = $2, payment_intent = $3, card = $4, tries = $5, next_try_on = null, last_error = null
          where id = $1`,
        [d.id, deps.now(), r.payment, r.card, tries],
      );
      // The card's date as Stripe has it now (its updater may have renewed it): kept for the payments left on it.
      const exp = expiresOn(r.expires);
      if (exp)
        await q.query("update player_payments set card_expires = $3 where (id = $1 or (offer_id = $2 and status in ('scheduled', 'failed'))) and payment_method = $4", [
          d.id,
          d.offer_id,
          exp,
          d.payment_method,
        ]);
      const receipt: Receipt = {
        to: await offerEmails(q, d.offer_id),
        player: d.player,
        team: d.team,
        what: payWhat(d.number, d.of_payments),
        cents: d.cents,
        card: d.card_fee_cents,
        card_text: r.card,
        next: await nextDue(q, d.offer_id),
        level: d.level,
        warn: await expiryWarning(q, d.offer_id),
      };
      return { paid: true as const, receipt };
    }
    const next = tries < MAX_TRIES ? addDays(today, RETRY_AFTER[tries - 1]) : null;
    await q.query("update player_payments set status = 'failed', tries = $2, next_try_on = $3, last_error = $4 where id = $1", [
      d.id,
      tries,
      next,
      r.message.slice(0, 200),
    ]);
    return { paid: false as const, d, tries, next, why: r.message, parents: await offerEmails(q, d.offer_id), directors: await directorEmails(q) };
  });
  if (!done) return "skipped";
  if (done.paid) {
    await sendReceipt(deps, done.receipt);
    return "paid";
  }
  const { d, tries, next, why } = done;
  const amount = `${money(d.cents)}${d.card_fee_cents ? ` + ${money(d.card_fee_cents)} card fee` : ""}`;
  await mail(deps, done.parents, `Payment declined: ${d.player}, ${d.team}`, [
    `${payWhat(d.number, d.of_payments)} for ${d.player} on ${d.team} (${amount}) didn't go through: ${why}`,
    next ? `We'll try the card again on ${dayWords(next)}.` : "We won't try the card again.",
    "",
    `Pay now with this card or another in 👪 My family: ${site(deps)}/`,
  ]);
  await mail(deps, done.directors, `Fee payment declined: ${d.player}, ${d.team}`, [
    `${payWhat(d.number, d.of_payments)} for ${d.player} on ${d.team} (${amount}) was declined (try ${tries} of ${MAX_TRIES}): ${why}`,
    next ? `The app tries again on ${dayWords(next)}; the parents were emailed a Pay now link.` : "No more automatic tries; the parents were emailed a Pay now link.",
    "",
    `See 💳 Fee payments on Home: ${site(deps)}/`,
  ]);
  return "declined";
}

// A parent on the player: delay a payment still to be charged, once, by up to 7 days.
export async function delayPayment(deps: Pick<Deps, "pool" | "now">, viewer: SessionUser, paymentId: unknown, to: unknown): Promise<Result<{ dueOn: string }>> {
  if (!isId(paymentId) || !isDate(to)) return { ok: false, message: "Pick the new date." };
  return withTx(deps.pool, async (q) => {
    const cell = await cellOf(q, viewer);
    const p = (
      await q.query<{ due_on: string; delayed_from: string | null; status: string }>(
        `select to_char(p.due_on, 'YYYY-MM-DD') as due_on, p.delayed_from::text, p.status
           from player_payments p join roster_offers o on o.id = p.offer_id join tryout_signups s on s.id = o.signup_id
          where p.id = $1 and ${PARENT_SQL} for update of p`,
        [paymentId, cell ?? ""],
      )
    ).rows[0];
    if (!p || !cell) return { ok: false as const, message: "That payment wasn't found." };
    if (p.status !== "scheduled") return { ok: false as const, message: "Only a payment still to come can be delayed." };
    if (p.delayed_from) return { ok: false as const, message: "This payment was already delayed once." };
    const today = easternDate(deps.now());
    if (p.due_on <= today) return { ok: false as const, message: "This payment is due today, so it can't be delayed now." };
    if (to <= p.due_on || to > addDays(p.due_on, DELAY_DAYS))
      return { ok: false as const, message: `Pick a day after ${dayWords(p.due_on)}, up to ${DELAY_DAYS} days later.` };
    await q.query("update player_payments set delayed_from = due_on, due_on = $2 where id = $1", [paymentId, to]);
    return { ok: true as const, dueOn: to };
  });
}

// 💳 Fee payments (Home, Thunder's Directors of Programs): Failed and Late first (most overdue first), then Due in the
// next 7 days, then Delayed.
export type FeeRow = {
  offerId: string;
  player: string;
  team: string;
  number: number;
  of: number;
  cents: number;
  cardFee: number;
  dueOn: string;
  state: "failed" | "late" | "soon" | "delayed";
  tries: number;
  error: string | null;
  nextTry: string | null;
  delayedFrom: string | null;
};
const ORDER = { failed: 0, late: 1, soon: 2, delayed: 3 } as const;
export async function feeReport(deps: Pick<Deps, "pool" | "now">, viewer: SessionUser): Promise<FeeRow[] | null> {
  if (!hasArea(viewer, "teams")) return null;
  const today = easternDate(deps.now());
  const r = await deps.pool.query<FeeRow>(
    `select p.offer_id::text as "offerId", s.first_name || ' ' || s.last_name as player, t.name as team, p.number, p.of_payments as of,
            p.cents, p.card_fee_cents as "cardFee", to_char(p.due_on, 'YYYY-MM-DD') as "dueOn",
            case when p.status = 'failed' then 'failed' when p.due_on < $1::date then 'late'
                 when p.due_on <= $2::date then 'soon' else 'delayed' end as state,
            p.tries, p.last_error as error, to_char(p.next_try_on, 'YYYY-MM-DD') as "nextTry", to_char(p.delayed_from, 'YYYY-MM-DD') as "delayedFrom"
       from player_payments p join roster_offers o on o.id = p.offer_id join tryout_signups s on s.id = o.signup_id join teams t on t.id = o.team_id
      where p.status = 'failed' or (p.status = 'scheduled' and (p.due_on <= $2::date or p.delayed_from is not null))`,
    [today, addDays(today, 7)],
  );
  return r.rows.sort(
    (a, b) => ORDER[a.state] - ORDER[b.state] || a.dueOn.localeCompare(b.dueOn) || a.player.localeCompare(b.player) || a.number - b.number,
  );
}

// A team's players on a payment plan (its Roster card): "Plan 2 of 4", or Late while a payment is declined or overdue.
export async function planLabels(q: Q, teamId: string, now: Date): Promise<Map<string, { label: string; late: boolean }>> {
  const r = await q.query<{ id: string; paid: number; of: number; late: boolean; left: number }>(
    `select o.registrant_id as id, count(*) filter (where p.status = 'paid')::int as paid, max(p.of_payments) as of,
            bool_or(p.status = 'failed' or (p.status = 'scheduled' and p.due_on < $2::date)) as late,
            count(*) filter (where p.status in ('scheduled', 'failed'))::int as left
       from roster_offers o join player_payments p on p.offer_id = o.id
      where o.team_id = $1 and o.status = 'accepted' and p.status <> 'canceled' and p.status <> 'pending'
      group by o.registrant_id`,
    [teamId, easternDate(now)],
  );
  return new Map(
    r.rows.filter((x) => x.left > 0).map((x) => [x.id, { label: x.late ? `Late · plan ${x.paid} of ${x.of}` : `Plan ${x.paid} of ${x.of}`, late: x.late }]),
  );
}

// Home's 💳 Fee payments title: failed or late payments (red), and whether any plan has payments still to come.
export async function feeCounts(q: Q, now: Date): Promise<{ problems: number; open: number; paid: number }> {
  const r = await q.query<{ problems: number; open: number; paid: number }>(
    `select count(*) filter (where status = 'failed' or (status = 'scheduled' and due_on < $1::date))::int as problems,
            count(*) filter (where status in ('scheduled', 'failed'))::int as open,
            count(*) filter (where status = 'paid' and method in ('card', 'cash', 'check'))::int as paid
       from player_payments where status in ('scheduled', 'failed', 'paid')`,
    [easternDate(now)],
  );
  return r.rows[0] ?? { problems: 0, open: 0, paid: 0 };
}
