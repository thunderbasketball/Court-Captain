// CourtUniforms step 4 (Earl, Dec 24): parents order uniforms and pay the Uniform fee first; coaches ask them to order; a
// Director of Uniforms records cash, check or waived.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { familyTeams } from "./family-team";
import type { StripeApi } from "./stripe/connect";
import { cardFee } from "./stripe/card-fee";
import { handleStripeEvent } from "./stripe/webhook";
import { createTestDb } from "./testing/db";
import { askParentToOrder, confirmUniformPayment, recordUniformPayment, startUniformPayment } from "./uniform-payments";
import { answerUniform, listUniformOrders, listUniforms } from "./uniforms";

const person = (coachId: string, firstName: string, isDirector = false): SessionUser => ({
  coachId,
  firstName,
  lastName: "X",
  isDirector,
  isCoach: true,
  requestPending: false,
  hasThunderRole: true,
});
const director = person("9913694", "Earl", true);
const coach = person("5550001", "Tess"); // Team Parent on the team: sees its roster
const stranger = person("5550002", "Amy");
const pat = person("5550009", "Pat"); // Dee's parent

describe("paying for a uniform", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const mail: Mail[] = [];
  const checkouts: Parameters<StripeApi["createCheckout"]>[0][] = [];
  let paid = true;
  const stripe: StripeApi = {
    live: false,
    createAccount: async () => "acct_x",
    isReady: async () => true,
    onboardingLink: async () => "https://stripe.test",
    createCheckout: async (p) => {
      checkouts.push(p);
      return { id: `cs_test_u${checkouts.length}`, url: "", clientSecret: `secret_${checkouts.length}` };
    },
    checkoutPaid: async () => paid,
    paymentDetails: async () => ({ payment: "pi_u", card: "Visa ending 4242" }),
    refund: async () => "re_1",
  };
  const deps = () => ({
    pool: db.pool,
    now: () => new Date("2026-12-24T17:00:00Z"),
    stripe,
    send: async (m: Mail) => void mail.push(m),
    appUrl: "https://court-captain.com",
  });
  let team = "";
  let dee = "";
  let fay = "";

  beforeEach(async () => {
    await db.reset();
    mail.length = 0;
    checkouts.length = 0;
    paid = true;
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell, email, verified_email) values
         ('5550001', 'Tess', 'X', '4235550001', 'tess@x.com', 'tess@x.com'), ('5550002', 'Amy', 'X', '4235550002', 'amy@x.com', 'amy@x.com'),
         ('5550009', 'Pat', 'X', '4235550009', 'pat@x.com', 'pat@x.com')`,
    );
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled, fee_payer) values ('thunder', false, 'acct_thunder', 'Earl X', true, 'team')",
    );
    await db.pool.query("insert into uniform_settings (org, fee_cents, sizes, set_by) values ('thunder', 6500, '{YM,YL}', 'x')");
    const spring = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x') returning id::text",
      )
    ).rows[0].id;
    team = (
      await db.pool.query<{ id: string }>(
        "insert into teams (name, gender, grades, grade_sort, level, created_by, program_id) values ('4G Spring', 'Girls', '{4}', 4, 'REC', 'x', $1) returning id::text",
        [spring],
      )
    ).rows[0].id;
    await db.pool.query("insert into team_staff (team_id, coach_id, role, added_by) values ($1, '5550001', 'TeamParent', 'x')", [team]);
    const signup = async (first: string, cell: string, email: string) => {
      const id = (
        await db.pool.query<{ id: string }>(
          `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email)
           values ($1, $2, 'Ray', 'Girls', '4', '2016-06-01', 'School', 'P', $3, $4) returning id::text`,
          [spring, first, cell, email],
        )
      ).rows[0].id;
      await db.pool.query(
        "insert into team_players (team_id, registrant_id, first_name, last_name, gender, grade, grade_sort, rostered_by, rostered_at) values ($1, $2, $3, 'Ray', 'Girls', '4', 4, 'x', now())",
        [team, `tryout-${id}`, first],
      );
      return `tryout-${id}`;
    };
    dee = await signup("Dee", "4235550009", "pat@x.com");
    fay = await signup("Fay", "4235550008", "fayparent@x.com");
  });

  const row = async (id: string) => (await listUniforms(deps(), coach, team))!.find((r) => r.registrantId === id)!;
  const order = (needs = true) => answerUniform(deps(), pat, team, dee, needs, needs ? "YM" : null, { number: "9", alt: "12" });

  it("a coach asks the parent to order; the parent's order waits for payment and isn't ordered until it's paid", async () => {
    // The coach asks (only the team's staff); the parents are emailed and My family says so.
    expect(await askParentToOrder(deps(), stranger, team, dee, true)).toMatchObject({ ok: false });
    expect(await askParentToOrder(deps(), coach, team, dee, true)).toEqual({ ok: true, by: "Tess X" });
    expect(mail.map((m) => [m.to, m.subject])).toEqual([["pat@x.com", "Order a uniform for Dee Ray"]]);
    expect(await row(dee)).toMatchObject({ askedParentBy: "Tess X", awaiting: false, ordered: false });
    const kid = async () => (await familyTeams(deps(), "5550009"))!.teams[0].kids[0].uniform;
    expect(await kid()).toMatchObject({ coachAsked: "Tess X", awaiting: false });

    // The parent orders: waiting for payment, not on the vendor's list.
    expect(await order()).toEqual({ ok: true, by: "Pat X", pay: true });
    expect(await row(dee)).toMatchObject({ awaiting: true, ordered: false, neededBy: null, parentAnswer: "yes", parentSize: "YM" });
    expect(await kid()).toMatchObject({ awaiting: true, coachAsked: null });
    expect((await listUniformOrders(deps(), director)).map((o) => o.registrantId)).not.toContain(dee);

    // Only their parent opens Stripe's form: the fee plus the family's card fee, on Thunder's account.
    expect(await startUniformPayment(deps(), stranger, team, dee, "https://court-captain.com")).toMatchObject({ ok: false });
    const start = await startUniformPayment(deps(), pat, team, dee, "https://court-captain.com");
    expect(start).toEqual({ ok: true, clientSecret: "secret_1", account: "acct_thunder" });
    expect(checkouts[0]).toMatchObject({
      account: "acct_thunder",
      lines: [
        { name: "4G Spring · Dee Ray · uniform, YM", cents: 6500 },
        { name: "Card fee", cents: cardFee(6500) },
      ],
      uniform: true,
      player: { saveCard: false, statementSuffix: "UNIFORM" },
    });
    const pay = (await db.pool.query<{ id: string }>("select id::text from uniform_payments where status = 'pending'")).rows[0].id;

    // Not paid yet: still waiting. Paid: on the next order, with their size; a receipt to the parents.
    paid = false;
    expect(await confirmUniformPayment(deps(), pay, "cs_test_u1")).toEqual({ ok: true, paid: false });
    expect(await row(dee)).toMatchObject({ awaiting: true });
    paid = true;
    expect(await confirmUniformPayment(deps(), pay, "cs_test_wrong")).toMatchObject({ ok: false });
    expect(await confirmUniformPayment(deps(), pay, "cs_test_u1")).toEqual({ ok: true, paid: true });
    expect(await confirmUniformPayment(deps(), pay, "cs_test_u1")).toEqual({ ok: true, paid: true }); // once only
    expect(await row(dee)).toMatchObject({ awaiting: false, ordered: true, neededBy: "Pat X", size: "YM", number: null });
    expect((await listUniformOrders(deps(), director)).map((o) => o.registrantId)).toContain(dee);
    // Paid and on the next order: they can still change the size and numbers (nothing more to pay) until it's sent.
    expect(await answerUniform(deps(), pat, team, dee, true, "YL", { number: "3", alt: "4" })).toEqual({ ok: true, by: "Pat X", pay: false });
    expect(await row(dee)).toMatchObject({ ordered: true, size: "YL", parentSize: "YL", parentNumber: "3", parentAlt: "4" });
    expect((await db.pool.query("select count(*)::int as n from uniform_payments where status = 'pending'")).rows[0].n).toBe(0);
    expect(await answerUniform(deps(), pat, team, dee, true, "YM", { number: "9", alt: "12" })).toMatchObject({ ok: true, pay: false });
    const receipts = mail.filter((m) => m.subject.startsWith("Receipt"));
    expect(receipts).toHaveLength(1);
    expect(receipts[0].text).toContain("Uniform fee: $65");
    expect(receipts[0].text).toContain("Paid with Visa ending 4242");
    expect(await kid()).toMatchObject({ asked: true, awaiting: false });

    // Paid: No doesn't take it back.
    expect(await order(false)).toMatchObject({ ok: false, message: /It's paid/ });
  });

  it("No before paying cancels the order; Stripe's notice confirms a payment too", async () => {
    expect(await order()).toMatchObject({ pay: true });
    await startUniformPayment(deps(), pat, team, dee, "https://court-captain.com");
    expect(await order(false)).toMatchObject({ ok: true });
    expect(await row(dee)).toMatchObject({ awaiting: false, ordered: false, parentAnswer: "no" });
    expect((await db.pool.query("select status from uniform_payments")).rows).toEqual([{ status: "canceled" }]);
    expect(await startUniformPayment(deps(), pat, team, dee, "https://court-captain.com")).toMatchObject({ ok: false, message: /Nothing is waiting/ });

    // Ordered again and paid: Stripe's notice puts it on the order.
    await order();
    await startUniformPayment(deps(), pat, team, dee, "https://court-captain.com");
    const pay = (await db.pool.query<{ id: string }>("select id::text from uniform_payments where status = 'pending'")).rows[0].id;
    expect(
      await handleStripeEvent(deps(), {
        type: "checkout.session.completed",
        account: "acct_thunder",
        data: { object: { id: `cs_test_u${checkouts.length}`, object: "checkout.session", metadata: { courtcaptain_uniform_payment: pay } } },
      }),
    ).toBe("uniform fee paid");
    expect(await row(dee)).toMatchObject({ ordered: true, awaiting: false });
  });

  it("a Director of Uniforms records cash, check or waived for an order waiting for payment", async () => {
    expect(await order()).toMatchObject({ pay: true });
    expect(await recordUniformPayment(deps(), coach, team, dee, "cash")).toMatchObject({ ok: false, message: /Director of Uniforms/ });
    expect(await recordUniformPayment(deps(), director, team, fay, "cash")).toMatchObject({ ok: false, message: "Nothing is waiting for payment." });
    expect(await recordUniformPayment(deps(), director, team, dee, "check")).toEqual({ ok: true, cents: 6500 });
    expect(await row(dee)).toMatchObject({ ordered: true, awaiting: false, size: "YM" });
    expect((await db.pool.query("select method, cents, status, recorded_by from uniform_payments")).rows).toEqual([
      { method: "check", cents: 6500, status: "paid", recorded_by: "Earl X" },
    ]);
  });
});
