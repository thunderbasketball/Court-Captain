// Spring rosters, step 3 part 3 (Earl, Dec 24): refunds of team fee payments. Thunder's Owners only; up to the payment's
// fee less a 10% admin fee (the card fee is kept), less what's already refunded; by card through Stripe (a Checkout's or
// a monthly charge's payment) or recorded in cash or check; "Also take the player off the team" cancels the payments
// left; the parents get an email.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { runFeeJob } from "./fee-charges";
import { groupPaid, paidPayments, refundFee } from "./fee-refunds";
import { confirmPlayerPayment, recordPayment, startOfferPayment } from "./player-fees";
import { answerOffer, makeOffer } from "./roster-offers";
import type { StripeApi } from "./stripe/connect";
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

describe("refunding team fees", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  let clock = new Date("2026-12-22T17:00:00Z");
  const mail: Mail[] = [];
  const checkouts: Parameters<StripeApi["createCheckout"]>[0][] = [];
  const charges: Parameters<NonNullable<StripeApi["chargeSaved"]>>[0][] = [];
  const refunds: Parameters<NonNullable<StripeApi["refundIntent"]>>[0][] = [];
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
    refundIntent: async (p) => {
      refunds.push(p);
      return `re_${refunds.length}`;
    },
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
    refunds.length = 0;
    declines = 0;
    customer = "cus_1";
    setups.length = 0;
    setup = { done: true, customer: "cus_1", paymentMethod: "pm_new", card: "Mastercard ending 4444", expires: "2029-12" };
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell, email) values ('5551111', 'Pat', 'Zed', '4235551111', 'pat@example.com'),
         ('5553333', 'Kim', 'Q', '4235553333', 'kim@example.com'), ('5550004', 'Dee', 'Dir', '4235550004', 'dee@example.com')`,
    );
    await db.pool.query("insert into org_roles (coach_id, org, role, granted_by) values ('5550004', 'thunder', 'Director', 't')");
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550009', 'Olive', 'Owner', '4235550009')");
    await db.pool.query("insert into org_roles (coach_id, org, role, granted_by) values ('5550009', 'thunder', 'Owner', 't')");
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

  const at = (iso: string) => (clock = new Date(iso));
  const owner = person("5550009", "Olive");
  const pays = async () => (await paidPayments(db.pool, owner))!;
  const onRoster = async () => (await db.pool.query("select 1 from team_players where team_id = $1", [team])).rowCount;

  it("Owners only; a player's payments together, up to the fees less 10% admin (card fees kept), more than once; through Stripe; the parents emailed", async () => {
    // Payment 1 of 4 ($87.50 + card fee) so far. Kept: the card fee and $8.75 → up to $78.75.
    const [first] = await pays();
    expect(first).toMatchObject({ number: 1, of: 4, cents: 8750, method: "card", adminCents: 875, leftCents: 7875, onTeam: true });
    expect(await refundFee(deps(), director, offer, 1000)).toEqual({ ok: false, message: "Only Thunder's Owners can refund." });
    expect(await refundFee(deps(), owner, offer, 7876)).toMatchObject({ ok: false, message: expect.stringContaining("At most $78.75") });
    expect(await refundFee(deps(), owner, offer, 5000)).toEqual({ ok: true, left: 2875, removed: false });
    expect(refunds[0]).toEqual({ account: "acct_thunder", paymentIntent: "pi_1", cents: 5000, key: `cc-pp-refund-${first.id}-0-5000` });
    expect(mail[0]).toMatchObject({ to: "pat@example.com", subject: "Refund: Ava Zed, 4G A" });
    expect(mail[0].text).toContain("$50 was refunded to your Visa ending 4242 for Ava Zed's 4G A fee.");
    expect(mail[0].text).toContain("Kept: the card fee and a 10% admin fee ($8.75).");
    // Payment 2 is charged: the refund spreads over both, newest first, each up to its own limit.
    at("2027-01-22T15:00:00Z");
    expect((await runFeeJob(deps())).charged).toBe(1);
    const g = groupPaid(await pays());
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ paidCents: 17500, adminCents: 1750, refundedCents: 5000, leftCents: 2875 + 7875 });
    expect(await refundFee(deps(), owner, offer, 10000)).toEqual({ ok: true, left: 750, removed: false });
    expect(refunds.slice(1).map((r) => [r.paymentIntent, r.cents])).toEqual([
      ["pi_c1", 7875],
      ["pi_1", 2125],
    ]);
    expect(await refundFee(deps(), owner, offer, 751)).toMatchObject({ ok: false, message: expect.stringContaining("At most $7.50") });
    expect(await refundFee(deps(), owner, offer, 750)).toEqual({ ok: true, left: 0, removed: false });
    expect(await refundFee(deps(), owner, offer, 1)).toMatchObject({ ok: false, message: expect.stringContaining("Nothing is left") });
    // Still on the team; the payments left still come.
    expect(await onRoster()).toBe(1);
    expect((await db.pool.query("select count(*)::int as n from player_payments where offer_id = $1 and status = 'scheduled'", [offer])).rows[0].n).toBe(2);
    // Directors of Programs see the list too (no Refund for them: the server refuses, above).
    expect(await paidPayments(db.pool, director)).toHaveLength(2);
    expect(await paidPayments(db.pool, stranger)).toBeNull();
  });

  it("Also take off the team: off the roster, payments left canceled, offer withdrawn; not twice", async () => {
    expect(await refundFee(deps(), owner, offer, 7875, true)).toEqual({ ok: true, left: 0, removed: true });
    expect(await onRoster()).toBe(0);
    expect(
      (await db.pool.query("select status from player_payments where offer_id = $1 and number > 1 order by number", [offer])).rows.map((r) => r.status),
    ).toEqual(["canceled", "canceled", "canceled"]);
    expect((await db.pool.query("select status from roster_offers where id = $1", [offer])).rows[0].status).toBe("withdrawn");
    expect(mail.at(-1)!.text).toContain("Ava Zed is no longer on 4G A, and no more payments will be charged.");
    at("2027-01-22T15:00:00Z");
    expect((await runFeeJob(deps())).charged).toBe(0);
    expect((await pays())[0].onTeam).toBe(false);
  });

  it("cash or check: recorded as given back that way (nothing through Stripe); mixed with a card payment", async () => {
    expect(await recordPayment(deps(), director, offer, "check", "")).toMatchObject({ ok: true, cents: 26250 });
    const g = groupPaid(await pays())[0];
    expect(g).toMatchObject({ paidCents: 35000, adminCents: 875 + 2625, leftCents: 7875 + 23625, methods: ["check", "card"] });
    expect(await refundFee(deps(), owner, offer, 23625 + 1000)).toEqual({ ok: true, left: 6875, removed: false });
    expect(refunds.map((r) => r.cents)).toEqual([1000]);
    expect((await db.pool.query("select method, cents, refund_id is null as by_hand from player_refunds order by id")).rows).toEqual([
      { method: "check", cents: 23625, by_hand: true },
      { method: "card", cents: 1000, by_hand: false },
    ]);
    expect(mail.at(-1)!.text).toContain("$246.25 was refunded ($236.25 by check and $10 to your Visa ending 4242) for Ava Zed's 4G A fee.");
  });
});
