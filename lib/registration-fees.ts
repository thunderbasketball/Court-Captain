import type { Pool } from "pg";
import type { SessionUser } from "./auth/service";
import { isOrgOwner } from "./org-admin";
import { withTx } from "./sql";

// A Winter 26/27 player's fees, kept in the app (Jan 1, 2027: TeamSnap is retired, so its amounts no longer update;
// Earl: "an apply payment or apply discount, and then it logs which was applied and by who. And then it'll adjust the
// balance"). Thunder's Owners (who see Registrations). A payment adds to what's paid; a discount takes off the total;
// neither more than what's owed. A fee (Earl, Jan 1: "we need to add an add fee") adds to the total, so it's owed, and
// says what it's for. Each is kept in registration_fee_changes (what, how much, who, when, a note), and the
// registration shows who last changed it. Checked here, on the server, in a transaction (the row locked).
type Deps = { pool: Pool; now: () => Date };
type Result = { ok: true; owes: string } | { ok: false; message: string };
export type FeeEntryKind = "payment" | "discount" | "fee";

const MONEY = /^\d{1,5}(\.\d{1,2})?$/;
const clean = (v: unknown) => String(v ?? "").trim().replace(/^\$/, "").replace(/,/g, "");

export async function applyFeeEntry(
  deps: Deps,
  viewer: SessionUser,
  input: { registrantId: unknown; kind: unknown; amount: unknown; note?: unknown },
): Promise<Result> {
  if (viewer.actingBy) return { ok: false, message: "You're viewing as someone else, so nothing can be changed." };
  if (!(await isOrgOwner(deps.pool, viewer.coachId, "thunder"))) return { ok: false, message: "Only Thunder's Owners can change fees." };
  const kind = input.kind === "payment" || input.kind === "discount" || input.kind === "fee" ? input.kind : null;
  if (!kind) return { ok: false, message: "Pick Apply payment, Apply discount or Add fee." };
  const amount = clean(input.amount);
  if (!MONEY.test(amount) || Number(amount) <= 0) return { ok: false, message: "Type the amount in dollars, like 100 or 87.50." };
  const id = String(input.registrantId ?? "");
  const note = String(input.note ?? "").trim().replace(/\s+/g, " ").slice(0, 200) || null;
  if (kind === "fee" && !note) return { ok: false, message: "Say what the fee is for, like Late fee or Tournament fee." };
  const by = `${viewer.firstName} ${viewer.lastName}`.trim();
  return withTx(deps.pool, async (q) => {
    const cur = await q.query<{ total: string; paid: string; waived: string | null }>(
      `select coalesce(total_fees, 0)::text as total, coalesce(amount_paid, 0)::text as paid, fees_waived_by as waived
         from registrations where registrant_id = $1 for update`,
      [id],
    );
    if (!cur.rowCount) return { ok: false as const, message: "That player isn't in the registrations." };
    if (cur.rows[0].waived) return { ok: false as const, message: "This player's fees are waived." };
    const total = Number(cur.rows[0].total);
    const paid = Number(cur.rows[0].paid);
    const owed = Math.round((total - paid) * 100) / 100;
    if (kind !== "fee" && Number(amount) > owed + 0.001)
      return { ok: false as const, message: owed > 0 ? `That's more than they owe ($${owed.toFixed(2)}).` : "They don't owe anything." };
    const newTotal = kind === "discount" ? total - Number(amount) : kind === "fee" ? total + Number(amount) : total;
    const newPaid = kind === "payment" ? paid + Number(amount) : paid;
    const now = deps.now();
    await q.query(
      `update registrations set total_fees = $2, amount_paid = $3, amount_remaining = $2::numeric - $3::numeric,
              fees_changed_by = $4, fees_changed_at = $5
        where registrant_id = $1`,
      [id, newTotal.toFixed(2), newPaid.toFixed(2), by, now],
    );
    await q.query(
      `insert into registration_fee_changes (registrant_id, kind, amount, total_before, paid_before, total_after, paid_after, note, changed_by, changed_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, kind, amount, total.toFixed(2), paid.toFixed(2), newTotal.toFixed(2), newPaid.toFixed(2), note, by, now],
    );
    return { ok: true as const, owes: (newTotal - newPaid).toFixed(2) };
  });
}

// A player's fee history, newest first (shown under Fees on Registrations).
export type FeeEntry = {
  kind: "payment" | "discount" | "fee" | "set";
  amount: string | null;
  note: string | null;
  by: string;
  at: string;
  owesAfter: string | null; // what they owed after it
};
export async function feeHistory(q: Pick<Pool, "query">, registrantIds: string[]): Promise<Map<string, FeeEntry[]>> {
  const out = new Map<string, FeeEntry[]>();
  if (!registrantIds.length) return out;
  const has = await q.query<{ t: string | null }>("select to_regclass('registration_fee_changes')::text as t");
  if (!has.rows[0]?.t) return out;
  const kindCol = await q.query("select 1 from information_schema.columns where table_name = 'registration_fee_changes' and column_name = 'kind' limit 1");
  const r = await q.query<FeeEntry & { id: string }>(
    `select registrant_id as id, ${kindCol.rowCount ? "kind, amount::text as amount" : "'set' as kind, null as amount"}, note,
            changed_by as by, changed_at::text as at, (c.total_after - c.paid_after)::text as "owesAfter"
       from registration_fee_changes c where c.registrant_id = any($1::text[]) order by c.changed_at desc, c.id desc`,
    [registrantIds],
  );
  for (const x of r.rows) {
    const list = out.get(x.id) ?? [];
    list.push({ kind: x.kind, amount: x.amount, note: x.note, by: x.by, at: x.at, owesAfter: x.owesAfter });
    out.set(x.id, list);
  }
  return out;
}
