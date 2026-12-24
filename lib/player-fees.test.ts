// Spring rosters, step 3 part 1 (Earl, Dec 22): paying the fee. After accepting, a parent on the player pays in full or
// the 1st of its payments (Local 3, Regional 4, National 5) by card within 4 days; paid, the player is on the roster
// and the later payments are due monthly. Not paid in 4 days: unpaid, and the spot goes back. A Director of Programs
// records cash or check, or waives the fee.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "./auth/service";
import type { Mail } from "./email";
import { addMonths, confirmPlayerPayment, payChoice, recordPayment, splitCents, startOfferPayment } from "./player-fees";
import { listRoster, rosterBoard } from "./rosters";
import { answerOffer, familyOffers, makeOffer, teamOffers } from "./roster-offers";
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

describe("fee math", () => {
  it("splits into equal parts, the 1st taking odd cents; monthly dates keep to the month's end", () => {
    expect(splitCents(35000, 4)).toEqual([8750, 8750, 8750, 8750]);
    expect(splitCents(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(splitCents(500, 1)).toEqual([500]);
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2026-12-22", 2)).toBe("2027-02-22");
    expect(payChoice(35000, 4)).toMatchObject({ full: { cents: 35000 }, parts: { n: 4, first: 8750, each: 8750 } });
    expect(payChoice(35000, 1).parts).toBeNull();
    expect(payChoice(35000, 4, false).full.card).toBe(0);
  });
});

describe("paying a team's fee", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  let clock = new Date("2026-12-22T17:00:00Z");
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
      return { id: `cs_test_${checkouts.length}`, url: "", clientSecret: `secret_${checkouts.length}` };
    },
    checkoutPaid: async () => paid,
    paymentDetails: async () => ({ payment: "pi_1", card: "Visa ending 4242", customer: "cus_1", paymentMethod: "pm_1" }),
    refund: async () => "re_1",
  };
  const deps = () => ({ pool: db.pool, now: () => clock, stripe, send: async (m: Mail) => void mail.push(m), appUrl: "https://court-captain.com" });
  let spring = "";
  let team = "";
  let ava = "";
  let offer = "";

  beforeEach(async () => {
    await db.reset();
    clock = new Date("2026-12-22T17:00:00Z");
    mail.length = 0;
    checkouts.length = 0;
    paid = true;
    await db.pool.query(
      `insert into users (coach_id, first_name, last_name, cell, email) values ('5551111', 'Pat', 'Zed', '4235551111', 'pat@example.com'),
         ('5553333', 'Kim', 'Q', '4235553333', 'kim@example.com')`,
    );
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled, fee_payer) values ('thunder', false, 'acct_thunder', 'Earl X', true, 'team')",
    );
    spring = (
      await db.pool.query<{ id: string }>(
        "insert into player_programs (org, kind, name, reg_opens, starts_on, created_by, team_levels) values ('thunder', 'Season', 'Spring 2027', '2026-12-31', '2027-03-01', 'x', '{Local,Regional}') returning id::text",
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
    ava = `tryout-${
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
  });

  const payments = async () =>
    (
      await db.pool.query<{ number: number; status: string; cents: number; card_fee_cents: number; due_on: string | null; method: string }>(
        "select number, status, cents, card_fee_cents, to_char(due_on, 'YYYY-MM-DD') as due_on, method from player_payments where offer_id = $1 order by number, id",
        [offer],
      )
    ).rows;

  it("pay in parts: the 1st payment + card fee by card, then on the roster, later payments monthly, receipt emailed", async () => {
    expect(await startOfferPayment(deps(), pat, offer, "parts", "https://court-captain.com")).toMatchObject({ ok: false }); // not accepted yet
    expect(await answerOffer(deps(), pat, offer, true)).toMatchObject({ ok: true });
    expect(await startOfferPayment(deps(), stranger, offer, "parts", "https://x")).toEqual({ ok: false, message: "That offer no longer exists." });
    const r = await startOfferPayment(deps(), pat, offer, "parts", "https://court-captain.com");
    expect(r).toEqual({ ok: true, clientSecret: "secret_1", account: "acct_thunder" });
    expect(checkouts[0]).toMatchObject({
      account: "acct_thunder",
      lines: [{ name: "4G A · Regional · Ava Zed · fee, payment 1 of 4", cents: 8750 }, { name: "Card fee", cents: 293 }],
      player: { saveCard: true, email: "pat@example.com", statementSuffix: "Regional" },
    });
    expect(checkouts[0].successUrl).toMatch(/^https:\/\/court-captain\.com\/family\/paid\?pp=\d+&session_id=\{CHECKOUT_SESSION_ID\}$/);
    const pp = checkouts[0].ref;
    // Not on the roster until Stripe says it's paid.
    paid = false;
    expect(await confirmPlayerPayment(deps(), pp, "cs_test_1")).toEqual({ ok: true, paid: false });
    expect(await listRoster(deps(), director, team)).toEqual([]);
    paid = true;
    expect(await confirmPlayerPayment(deps(), pp, "cs_test_9")).toMatchObject({ ok: false }); // someone else's Checkout
    expect(await confirmPlayerPayment(deps(), pp, "cs_test_1")).toEqual({ ok: true, paid: true });
    expect(await confirmPlayerPayment(deps(), pp, "cs_test_1")).toEqual({ ok: true, paid: true }); // again (Stripe's notice): once
    expect(await payments()).toEqual([
      { number: 1, status: "paid", cents: 8750, card_fee_cents: 293, due_on: null, method: "card" },
      { number: 2, status: "scheduled", cents: 8750, card_fee_cents: 293, due_on: "2027-01-22", method: "card" },
      { number: 3, status: "scheduled", cents: 8750, card_fee_cents: 293, due_on: "2027-02-22", method: "card" },
      { number: 4, status: "scheduled", cents: 8750, card_fee_cents: 293, due_on: "2027-03-22", method: "card" },
    ]);
    expect(await listRoster(deps(), director, team)).toMatchObject([{ registrantId: ava, rosteredBy: "Earl X" }]);
    expect(mail.filter((m) => m.subject.startsWith("Receipt"))).toHaveLength(1);
    expect(mail.find((m) => m.subject.startsWith("Receipt"))!.text).toContain("Payment 1 of 4: $87.50");
    expect((await familyOffers(db.pool, pat, clock))[0]).toMatchObject({ status: "accepted", paid: { count: 1, of: 4, nextDue: "2027-01-22" } });
    expect(await teamOffers(db.pool, team, clock)).toEqual([]); // on the roster now
    // Paid: the 4 days no longer matter.
    clock = new Date("2027-01-05T17:00:00Z");
    expect((await familyOffers(db.pool, pat, clock))[0].status).toBe("accepted");
  });

  it("in full: one payment; not paid in 4 days: unpaid, and the player is back on the board", async () => {
    await answerOffer(deps(), pat, offer, true);
    expect(await startOfferPayment(deps(), pat, offer, "full", "https://x")).toMatchObject({ ok: true });
    expect(checkouts[0].lines).toEqual([{ name: "4G A · Regional · Ava Zed · fee, paid in full", cents: 35000 }, { name: "Card fee", cents: 1077 }]);
    expect(checkouts[0].player).toMatchObject({ saveCard: false });
    // 4 days pass with no payment.
    clock = new Date("2026-12-26T17:00:01Z");
    expect((await familyOffers(db.pool, pat, clock))[0].status).toBe("unpaid");
    expect(await teamOffers(db.pool, team, clock)).toEqual([]);
    expect((await rosterBoard(deps(), director, "Girls", "4", spring))!.unrostered).toMatchObject([{ registrantId: ava }]);
    expect(await startOfferPayment(deps(), pat, offer, "full", "https://x")).toMatchObject({
      ok: false,
      message: expect.stringContaining("4 days to pay have passed"),
    });
  });

  it("a Director records cash or check, or waives it: on the roster, later payments canceled; others can't", async () => {
    await answerOffer(deps(), pat, offer, true);
    expect(await recordPayment(deps(), pat, offer, "cash", "")).toMatchObject({ ok: false });
    expect(await recordPayment(deps(), director, offer, "check", "#1042")).toEqual({ ok: true, cents: 35000 });
    expect(await payments()).toEqual([{ number: 1, status: "paid", cents: 35000, card_fee_cents: 0, due_on: null, method: "check" }]);
    expect(await listRoster(deps(), director, team)).toMatchObject([{ registrantId: ava }]);
    expect(await recordPayment(deps(), director, offer, "waived", "")).toEqual({ ok: false, message: "Ava Zed's fee is already paid." });
    expect((await familyOffers(db.pool, pat, clock))[0].paid).toMatchObject({ count: 1, of: 1, cents: 35000, waived: false });
  });

  it("after a plan's 1st payment, a waiver covers what's left and cancels the rest", async () => {
    await answerOffer(deps(), pat, offer, true);
    await startOfferPayment(deps(), pat, offer, "parts", "https://x");
    await confirmPlayerPayment(deps(), checkouts[0].ref, "cs_test_1");
    expect(await recordPayment(deps(), director, offer, "waived", "Scholarship")).toEqual({ ok: true, cents: 26250 });
    expect((await payments()).map((p) => [p.number, p.status, p.method, p.cents])).toEqual([
      [1, "paid", "card", 8750],
      [2, "canceled", "card", 8750],
      [2, "paid", "waived", 26250],
      [3, "canceled", "card", 8750],
      [4, "canceled", "card", 8750],
    ]);
  });
});
