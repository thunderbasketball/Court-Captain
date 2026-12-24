// Spring rosters, step 3 part 2 (Earl, Dec 22): a payment plan's monthly payments. A reminder 3 days before; charged to
// the saved card from 9 AM Eastern on the due date; declined: tried again 3 days later, then 7 days after (3 tries),
// emailing the parents (Pay now) and the Directors of Programs; Pay now is never retried by itself. Delay once, up to 7
// days; Pay the balance any time; Home's 💳 Fee payments report; Plan n of m / Late on the roster.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { delayPayment, feeCounts, feeReport, planLabels, runFeeJob } from "./fee-charges";
import { confirmCardChange, startCardChange } from "./fee-cards";
import { confirmPlayerPayment, startOfferPayment } from "./player-fees";
import { answerOffer, familyOffers, makeOffer } from "./roster-offers";
import type { StripeApi } from "./stripe/connect";
import { cardFee } from "./stripe/card-fee";
import { createTestDb } from "./testing/db";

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
const pat = person("5551111", "Pat");
const stranger = person("5553333", "Kim");

describe("monthly fee payments", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  let clock = new Date("2026-12-22T17:00:00Z");
  const mail: Mail[] = [];
  const checkouts: Parameters<StripeApi["createCheckout"]>[0][] = [];
  const charges: Parameters<NonNullable<StripeApi["chargeSaved"]>>[0][] = [];
  let declines = 0; // the next n charges are declined
  let customer = "cus_1";
  const setups: Parameters<NonNullable<StripeApi["createCardSetup"]>>[0][] = [];
  let setup = { done: true, customer: "cus_1", paymentMethod: "pm_new", card: "Mastercard ending 4444", expires: "2029-12" };
  const stripe: StripeApi = {
    live: false,
    createAccount: async () => "acct_x",
    isReady: async () => true,
    onboardingLink: async () => "https://stripe.test",
    createCheckout: async (p) => {
      checkouts.push(p);
      return { id: `cs_test_${checkouts.length}`, url: "", clientSecret: `secret_${checkouts.length}` };
    },
    checkoutPaid: async () => true,
    paymentDetails: async () => ({ payment: "pi_1", card: "Visa ending 4242", customer, paymentMethod: `pm_${customer}`, expires: "2030-12" }),
    createCardSetup: async (p) => {
      setups.push(p);
      return { id: `cs_setup_${setups.length}`, clientSecret: `setup_secret_${setups.length}` };
    },
    setupDetails: async () => setup,
    chargeSaved: async (p) => {
      charges.push(p);
      if (declines > 0) {
        declines--;
        return { ok: false, message: "Your card was declined." };
      }
      return { ok: true, payment: `pi_c${charges.length}`, card: "Visa ending 4242" };
    },
    refund: async () => "re_1",
  };
  const deps = () => ({ pool: db.pool, now: () => clock, stripe, send: async (m: Mail) => void mail.push(m), appUrl: "https://court-captain.com" });
  let team = "";
  let offer = "";

  // Ava accepted 4G A (Regional, $350 in 4) and made the 1st payment on Dec 22: payments 2–4 due Jan 22, Feb 22, Mar 22.
  beforeEach(async () => {
    await db.reset();
    clock = new Date("2026-12-22T17:00:00Z");
    mail.length = 0;
    checkouts.length = 0;
    charges.length = 0;
    declines = 0;
    customer = "cus_1";
    setups.length = 0;
    setup = { done: true, customer: "cus_1", paymentMethod: "pm_new", card: "Mastercard ending 4444", expires: "2029-12" };
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell, email) values ('5551111', 'Pat', 'Zed', '4235551111', 'pat@example.com'),
         ('5553333', 'Kim', 'Q', '4235553333', 'kim@example.com'), ('5550004', 'Dee', 'Dir', '4235550004', 'dee@example.com')`,
    );
    await db.pool.query("insert into org_roles (coach_id, org, role, granted_by) values ('5550004', 'thunder', 'Director', 't')");
    await db.pool.query("insert into director_areas (coach_id, org, area, granted_by) values ('5550004', 'thunder', 'teams', 't')");
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled, fee_payer) values ('thunder', false, 'acct_thunder', 'Earl X', true, 'team')",
    );
    const spring = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by, team_levels) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x', '{Regional}') returning id::text",
      )
    ).rows[0].id;
    const fee = (
      await db.pool.query<{ id: string }>(
        "insert into program_fee_levels (program_id, position, name, fee_cents, payments, set_by) values ($1, 1, 'Regional', 35000, 4, 'x') returning id::text",
        [spring],
      )
    ).rows[0].id;
    team = (
      await db.pool.query<{ id: string }>(
        "insert into teams (name, gender, grades, grade_sort, level, season_level, fee_level_id, created_by, program_id) values ('4G A', 'Girls', '{4}', 4, 'REC', 'Regional', $2, 'x', $1) returning id::text",
        [spring, fee],
      )
    ).rows[0].id;
    const ava = `tryout-${
      (
        await db.pool.query<{ id: string }>(
          `insert into tryout_signups (program_id, first_name, last_name, gender, grade, birthdate, school, parent_name, parent_cell, parent_email)
           values ($1, 'Ava', 'Zed', 'Girls', '4', '2016-05-01', 'School', 'Pat Zed', '4235551111', 'pat@example.com') returning id::text`,
          [spring],
        )
      ).rows[0].id
    }`;
    const m = await makeOffer(deps(), director, ava, team);
    if (!m.ok) throw new Error(m.message);
    offer = m.offerId;
    await answerOffer(deps(), pat, offer, true);
    await startOfferPayment(deps(), pat, offer, "parts", "https://x");
    await confirmPlayerPayment(deps(), checkouts[0].ref, "cs_test_1");
    mail.length = 0;
  });

  const rows = async () =>
    (
      await db.pool.query<{ number: number; status: string; due_on: string | null; tries: number; next_try_on: string | null; kind: string | null }>(
        `select number, status, to_char(due_on, 'YYYY-MM-DD') as due_on, tries, to_char(next_try_on, 'YYYY-MM-DD') as next_try_on, kind
           from player_payments where offer_id = $1 order by number, id`,
        [offer],
      )
    ).rows;
  const at = (iso: string) => (clock = new Date(iso));

  it("reminds 3 days before (once), charges from 9 AM Eastern on the due date (once), with a receipt", async () => {
    at("2027-01-18T17:00:00Z");
    expect(await runFeeJob(deps())).toEqual({ reminded: 0, charged: 0, declined: 0 });
    at("2027-01-19T17:00:00Z");
    expect(await runFeeJob(deps())).toEqual({ reminded: 1, charged: 0, declined: 0 });
    expect(mail[0]).toMatchObject({ to: "pat@example.com", subject: "Coming up: Ava Zed's payment for 4G A" });
    expect(mail[0].text).toContain("Payment 2 of 4 for Ava Zed on 4G A: $87.50 + $2.93 card fee.");
    expect(mail[0].text).toContain("Delay it up to 7 days");
    expect((await runFeeJob(deps())).reminded).toBe(0);
    at("2027-01-22T13:30:00Z"); // 8:30 AM Eastern
    expect((await runFeeJob(deps())).charged).toBe(0);
    at("2027-01-22T14:05:00Z"); // 9:05 AM Eastern
    expect(await runFeeJob(deps())).toEqual({ reminded: 0, charged: 1, declined: 0 });
    expect(charges.at(-1)).toMatchObject({ statementSuffix: "Regional", description: "4G A · Regional · Ava Zed · fee, payment 2 of 4" });
    expect(charges).toMatchObject([
      { account: "acct_thunder", customer: "cus_1", paymentMethod: "pm_cus_1", cents: 8750 + 293, key: expect.stringMatching(/^cc-pp-\d+-try-1$/) },
    ]);
    expect((await runFeeJob(deps())).charged).toBe(0); // not twice
    expect((await rows()).map((r) => [r.number, r.status])).toEqual([
      [1, "paid"],
      [2, "paid"],
      [3, "scheduled"],
      [4, "scheduled"],
    ]);
    const receipt = mail.find((m) => m.subject === "Receipt: Ava Zed, 4G A")!;
    expect(receipt.text).toContain("Payment 2 of 4: $87.50");
    expect(receipt.text).toContain("Feb 22, 2027");
    expect((await familyOffers(db.pool, pat, clock))[0].paid).toMatchObject({ count: 2, of: 4, leftCents: 17500, next: { dueOn: "2027-02-22" } });
    expect([...(await planLabels(db.pool, team, clock)).values()]).toEqual([{ label: "Plan 2 of 4", late: false }]);
  });

  it("declined: tried again 3 days later, then 7 days after (3 tries); parents and Directors emailed; Late on the report", async () => {
    declines = 3;
    at("2027-01-22T15:00:00Z");
    expect(await runFeeJob(deps())).toMatchObject({ charged: 0, declined: 1 });
    expect((await rows())[1]).toMatchObject({ status: "failed", tries: 1, next_try_on: "2027-01-25" });
    expect(mail.find((m) => m.subject === "Payment declined: Ava Zed, 4G A")!.text).toContain("We'll try the card again on Jan 25, 2027.");
    expect(mail.find((m) => m.subject === "Fee payment declined: Ava Zed, 4G A")).toMatchObject({ to: "dee@example.com" });
    expect(await feeCounts(db.pool, clock)).toEqual({ problems: 1, open: 3, paid: 1 });
    expect((await feeReport(deps(), director))![0]).toMatchObject({ player: "Ava Zed", state: "failed", number: 2, tries: 1, nextTry: "2027-01-25" });
    expect(await feeReport(deps(), stranger)).toBeNull();
    const labels = await planLabels(db.pool, team, clock);
    expect([...labels.values()]).toEqual([{ label: "Late · plan 1 of 4", late: true }]);
    at("2027-01-24T15:00:00Z");
    expect((await runFeeJob(deps())).declined).toBe(0);
    at("2027-01-25T15:00:00Z");
    expect((await runFeeJob(deps())).declined).toBe(1);
    expect((await rows())[1]).toMatchObject({ tries: 2, next_try_on: "2027-02-01" });
    at("2027-02-01T15:00:00Z");
    expect((await runFeeJob(deps())).declined).toBe(1);
    expect((await rows())[1]).toMatchObject({ status: "failed", tries: 3, next_try_on: null });
    at("2027-02-15T15:00:00Z");
    await runFeeJob(deps());
    expect(charges.filter((c) => c.key.endsWith("-try-4"))).toEqual([]); // no 4th try
  });

  it("Pay now: the declined payment by card (a new card saved for the rest); never retried by itself", async () => {
    declines = 1;
    at("2027-01-22T15:00:00Z");
    await runFeeJob(deps());
    expect(await startOfferPayment(deps(), stranger, offer, "due", "https://x")).toMatchObject({ ok: false });
    expect(await startOfferPayment(deps(), pat, offer, "due", "https://x")).toMatchObject({ ok: true });
    expect(checkouts[1]).toMatchObject({ lines: [{ name: "4G A · Regional · Ava Zed · fee, payment 2 of 4", cents: 8750 }, { name: "Card fee", cents: 293 }], player: { saveCard: true } });
    // While it's open, the job leaves that payment alone.
    at("2027-01-25T15:00:00Z");
    await db.pool.query("update player_payments set started_at = $1 where kind = 'due'", [clock]);
    expect((await runFeeJob(deps())).declined + (await runFeeJob(deps())).charged).toBe(0);
    customer = "cus_2";
    expect(await confirmPlayerPayment(deps(), checkouts[1].ref, "cs_test_2")).toEqual({ ok: true, paid: true });
    expect((await rows()).map((r) => [r.number, r.status, r.kind])).toEqual([
      [1, "paid", "first"],
      [2, "canceled", null],
      [2, "paid", "due"],
      [3, "scheduled", null],
      [4, "scheduled", null],
    ]);
    const later = await db.pool.query<{ customer: string }>("select customer from player_payments where offer_id = $1 and status = 'scheduled'", [offer]);
    expect(later.rows.map((r) => r.customer)).toEqual(["cus_2", "cus_2"]);
    expect(await feeCounts(db.pool, clock)).toEqual({ problems: 0, open: 2, paid: 2 });
  });

  it("delay: once, after its date, up to 7 days, by a parent on the player", async () => {
    const next = (await familyOffers(db.pool, pat, clock))[0].paid!.next!;
    expect(next.dueOn).toBe("2027-01-22");
    expect(await delayPayment(deps(), stranger, next.id, "2027-01-25")).toEqual({ ok: false, message: "That payment wasn't found." });
    expect(await delayPayment(deps(), pat, next.id, "2027-01-30")).toMatchObject({ ok: false, message: expect.stringContaining("up to 7 days") });
    expect(await delayPayment(deps(), pat, next.id, "2027-01-22")).toMatchObject({ ok: false });
    expect(await delayPayment(deps(), pat, next.id, "2027-01-29")).toEqual({ ok: true, dueOn: "2027-01-29" });
    expect(await delayPayment(deps(), pat, next.id, "2027-01-30")).toEqual({ ok: false, message: "This payment was already delayed once." });
    expect((await feeReport(deps(), director))!).toMatchObject([{ state: "delayed", dueOn: "2027-01-29", delayedFrom: "2027-01-22" }]);
    // Not charged on the old date; charged on the new one; later payments keep their dates.
    at("2027-01-22T15:00:00Z");
    expect((await runFeeJob(deps())).charged).toBe(0);
    at("2027-01-29T15:00:00Z");
    expect((await runFeeJob(deps())).charged).toBe(1);
    expect((await rows()).map((r) => r.due_on)).toEqual([null, "2027-01-29", "2027-02-22", "2027-03-22"]);
  });

  it("pay the balance any time: everything left in one card payment; the rest are canceled", async () => {
    expect(await startOfferPayment(deps(), pat, offer, "balance", "https://x")).toMatchObject({ ok: true });
    expect(checkouts[1].lines).toEqual([
      { name: "4G A · Regional · Ava Zed · fee, the balance", cents: 26250 },
      { name: "Card fee", cents: cardFee(26250) },
    ]);
    expect(await confirmPlayerPayment(deps(), checkouts[1].ref, "cs_test_2")).toEqual({ ok: true, paid: true });
    expect((await rows()).filter((r) => r.status !== "canceled").map((r) => [r.number, r.status, r.kind])).toEqual([
      [1, "paid", "first"],
      [2, "paid", "balance"],
    ]);
    expect((await familyOffers(db.pool, pat, clock))[0].paid).toMatchObject({ leftCents: 0, next: null });
    expect(mail.find((m) => m.subject.startsWith("Receipt"))!.text).toContain("The balance of the fee: $262.50");
    expect(await startOfferPayment(deps(), pat, offer, "balance", "https://x")).toEqual({ ok: false, message: "The fee is already paid." });
    expect(await feeCounts(db.pool, clock)).toEqual({ problems: 0, open: 0, paid: 2 });
  });

  it("card expiry: kept with the plan; a warning (My family, reminder) when it expires before the last payment", async () => {
    let paid = (await familyOffers(db.pool, pat, clock))[0].paid!;
    expect(paid).toMatchObject({ card: "Visa ending 4242", cardExpires: "2030-12-31", lastDue: "2027-03-22" });
    // The card runs out in January: before the plan's last payment (Mar 22).
    await db.pool.query("update player_payments set card_expires = '2027-01-31' where offer_id = $1", [offer]);
    paid = (await familyOffers(db.pool, pat, clock))[0].paid!;
    expect(paid.cardExpires! < paid.lastDue!).toBe(true);
    at("2027-01-19T17:00:00Z");
    await runFeeJob(deps());
    expect(mail[0].text).toContain("Your Visa ending 4242 expires 01/27, before your last payment on Mar 22, 2027. Tap Change card");
    // Stripe's updater renewed it: the next charge brings the new date for the payments left.
    const before = stripe.chargeSaved;
    stripe.chargeSaved = async (p) => {
      charges.push(p);
      return { ok: true, payment: "pi_r", card: "Visa ending 4242", expires: "2031-01" };
    };
    at("2027-01-22T15:00:00Z");
    try {
      expect((await runFeeJob(deps())).charged).toBe(1);
    } finally {
      stripe.chargeSaved = before;
    }
    expect((await familyOffers(db.pool, pat, clock))[0].paid).toMatchObject({ cardExpires: "2031-01-31" });
    expect(mail.find((m) => m.subject.startsWith("Receipt"))!.text).not.toContain("Change card");
  });

  it("Change card: a parent on the player saves a new card (nothing charged); the payments left go to it", async () => {
    await db.pool.query("update player_payments set card_expires = '2027-01-31' where offer_id = $1", [offer]);
    expect(await startCardChange(deps(), stranger, offer, "https://x")).toEqual({ ok: false, message: "That offer no longer exists." });
    const r = await startCardChange(deps(), pat, offer, "https://x");
    expect(r).toEqual({ ok: true, clientSecret: "setup_secret_1", account: "acct_thunder" });
    expect(setups[0]).toMatchObject({ account: "acct_thunder", customer: "cus_1" });
    expect(setups[0].successUrl).toContain("/family/card?cc=");
    const id = setups[0].ref;
    expect(await confirmCardChange(deps(), id, "cs_setup_2")).toEqual({ ok: false, message: "That card change wasn't found." });
    // Not saved yet (the parent closed the form): nothing changes.
    setup = { ...setup, done: false };
    expect(await confirmCardChange(deps(), id, "cs_setup_1")).toEqual({ ok: true, done: false });
    setup = { ...setup, done: true };
    expect(await confirmCardChange(deps(), id, "cs_setup_1")).toEqual({ ok: true, done: true, card: "Mastercard ending 4444" });
    expect(await confirmCardChange(deps(), id, "cs_setup_1")).toMatchObject({ ok: true, done: true }); // the notice, after the return
    expect((await familyOffers(db.pool, pat, clock))[0].paid).toMatchObject({ card: "Mastercard ending 4444", cardExpires: "2029-12-31" });
    expect(charges).toHaveLength(0);
    at("2027-01-22T15:00:00Z");
    expect((await runFeeJob(deps())).charged).toBe(1);
    expect(charges[0]).toMatchObject({ customer: "cus_1", paymentMethod: "pm_new" });
    // The 1st payment (already paid) keeps the card it was paid with.
    const first = (await db.pool.query("select card from player_payments where offer_id = $1 and number = 1", [offer])).rows[0];
    expect(first.card).toBe("Visa ending 4242");
    // Nothing left to charge: no Change card.
    await startOfferPayment(deps(), pat, offer, "balance", "https://x");
    await confirmPlayerPayment(deps(), checkouts.at(-1)!.ref, `cs_test_${checkouts.length}`);
    expect(await startCardChange(deps(), pat, offer, "https://x")).toEqual({ ok: false, message: "There are no payments left to charge to a card." });
  });
});
