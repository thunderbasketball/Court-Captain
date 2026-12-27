import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "../auth/service";
import { registerAllOrgTeams, registerOrgTeam, teamPrograms } from "../org-leagues";
import { createOrganization } from "../org-signup";
import { createOrgTeam } from "../org-teams";
import { addDivision, deletePriceGroup, getProgram, leagueEntry, saveProgram, saveProgramDates, savePriceGroup, tagOrgs } from "../scenic-programs";
import { addLeagueDates } from "../league-dates";
import { createTestDb, grant } from "../testing/db";
import type { StripeApi } from "./connect";
import { cardFee, confirmPayment, insertPayment, openCheckout, payee, registerOrPay } from "./registration";
import { handleStripeEvent } from "./webhook";
import { cardPayments, fillStripeRefs, refundPayment } from "./refunds";
import { buildInvoice, invoiceEmail, invoiceFor, invoiceStatus, openInvoices, pastDueInvoices, payInvoice, programInvoices } from "../invoices";
import { deleteOrgTeam } from "../org-teams";

const ALL = { allSeason: true, days: [] };
const person = (coachId: string, firstName: string): SessionUser => ({
  coachId,
  firstName,
  lastName: "X",
  isDirector: false,
  isCoach: false,
  requestPending: false,
  hasThunderRole: false,
});
const jo = person("5550001", "Jo"); // East Ridge Owner
const dee = person("9913694", "Dee"); // Scenic City Admin
const org = "east-ridge-parks-and-rec";
const BASE = "https://app.test";

// A fake Stripe: remembers each Checkout (its lines) and which are paid.
function fakeStripe() {
  const checkouts: { id: string; account: string; lines: { name: string; cents: number }[]; successUrl: string; cancelUrl: string }[] = [];
  const paid = new Set<string>();
  const refunds: { account: string; sessionId: string; cents: number; key: string }[] = [];
  const api: StripeApi = {
    live: false,
    createAccount: async () => "acct_x",
    isReady: async () => true,
    onboardingLink: async () => "https://connect.stripe.test",
    createCheckout: async (p) => {
      const id = `cs_test_${p.ref}`;
      checkouts.push({ id, account: p.account, lines: p.lines, successUrl: p.successUrl, cancelUrl: p.cancelUrl });
      return p.embedded ? { id, url: "", clientSecret: `${id}_secret` } : { id, url: `https://checkout.stripe.test/${id}` };
    },
    checkoutPaid: async ({ id }) => paid.has(id),
    refund: async (r) => {
      refunds.push(r);
      return `re_test_${refunds.length}`;
    },
  };
  return { api, checkouts, paid, refunds };
}

describe("paying to register", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    db = await createTestDb();
  }, 180_000);
  afterAll(async () => db?.drop());
  const now = new Date("2026-11-02T15:00:00Z");
  let pid = "";

  beforeEach(async () => {
    await db.reset();
    await db.pool.query("delete from org_role_types where org not in ('thunder', 'scenic-city')");
    await db.pool.query("delete from organizations where slug not in ('thunder', 'scenic-city')");
    await db.pool.query(
      "insert into users (coach_id, first_name, last_name, cell) values ('5550001', 'Jo', 'X', '4235550001'), ('9913694', 'Dee', 'X', '4239913694')",
    );
    await grant(db.pool, "9913694 scenic-city Director", "9913694 scenic-city Admin");
    const deps = { pool: db.pool, now: () => now };
    await createOrganization(
      deps,
      jo,
      { name: "East Ridge Parks & Rec", short: "East Ridge", kind: "Organization", color: "#0f766e", features: ["court-club"] },
      null,
    );
    await db.pool.query(
      "insert into org_features (org, feature, source, turned_on_by) values ($1, 'court-sync', 'setup', 'test') on conflict do nothing",
      [org],
    );
    pid = (
      (await saveProgram(deps, dee, null, {
        kind: "League",
        name: "Winter League 2027",
        startsOn: "2027-01-09",
        endsOn: "2027-03-06",
        regOpens: "2026-11-01",
        regCloses: "2026-12-15",
        fee: "$150",
      })) as { id: string }
    ).id;
    await addDivision(deps, dee, pid, { gender: "Boys", from: 3, to: 4, levels: ["REC"] });
  });

  const team = async () =>
    ((await createOrgTeam({ pool: db.pool, now: () => now }, jo, org, { gender: "Boys", grades: ["4"], level: "REC" })) as { id: string }).id;
  const regOf = async (tid: string) => (await teamPrograms({ pool: db.pool, now: () => now }, jo, org, tid))!.programs[0].registered;

  it("card fee for the team: after Stripe's 2.9% + 30¢ the organization still gets the full price", () => {
    for (const c of [4000, 15000, 25000]) {
      const f = cardFee(c);
      expect(Math.round((c + f) * 0.971 - 30)).toBeGreaterThanOrEqual(c);
      expect(Math.round((c + f - 1) * 0.971 - 30)).toBeLessThan(c + 1);
    }
    expect(cardFee(25000)).toBe(778);
    expect(cardFee(0)).toBe(0);
  });

  it("Add dates from a League team page: to Stripe when it costs something, added only once paid; REC: ALL Season only", async () => {
    const s = fakeStripe();
    const deps = { pool: db.pool, stripe: s.api, now: () => now };
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled) values ('scenic-city', false, 'acct_league', 'Dee X', true)",
    );
    const lp = (
      (await saveProgram(deps, dee, null, {
        kind: "League",
        name: "Spring League",
        startsOn: "2027-03-01",
        endsOn: "2027-05-30",
        regOpens: "2026-11-01",
        regCloses: "2027-03-31",
        fee: "",
        options: [
          { kind: "single_1", fee: "35" },
          { kind: "single_2nd", fee: "20" },
        ],
      })) as { id: string }
    ).id;
    await saveProgramDates(deps, dee, lp, { add: ["2027-03-06", "2027-03-13"], addBrackets: [], remove: [] });
    await addDivision(deps, dee, lp, { gender: "Boys", from: 3, to: 4, levels: ["COMP"] });
    const tid = ((await createOrgTeam(deps, jo, org, { gender: "Boys", grades: ["4"], level: "COMP" })) as { id: string }).id;
    // Registered for Mar 6 (as its payment would).
    expect(await registerOrgTeam(deps, jo, org, tid, lp, { allSeason: false, days: [{ date: "2027-03-06", kind: "single_1" }] })).toMatchObject({ ok: true });
    const copy = (await db.pool.query<{ id: string }>("select id::text from scenic_teams where org_team_id = $1", [tid])).rows[0].id;
    const add13 = { allSeason: false, days: [{ date: "2027-03-13", kind: "single_1" }] };
    // In the page: Stripe's form (its client secret, on the League's account), nothing added yet either.
    const inPage = await addLeagueDates(deps, jo, lp, copy, add13, BASE, true);
    expect(inPage).toMatchObject({ ok: true, payInPage: { clientSecret: expect.stringMatching(/_secret$/), account: "acct_league" } });
    const r = await addLeagueDates(deps, jo, lp, copy, add13, BASE);
    expect(r).toMatchObject({ ok: true, pay: expect.stringContaining("https://checkout.stripe.test/") });
    expect(s.checkouts.at(-1)).toMatchObject({ lines: [{ name: "Spring League: 4B East Ridge TBD, Mar 13 1 game", cents: 3500 }] });
    const id = String((r as { pay: string }).pay.split("cs_test_")[1]);
    const dates = async () => Object.keys((await leagueEntry(db.pool, lp, copy)).entry!.perDate);
    expect(await dates()).toEqual(["2027-03-06"]); // not added until it's paid
    s.paid.add(`cs_test_${id}`);
    expect(await confirmPayment(deps, id, `cs_test_${id}`)).toMatchObject({ ok: true, registered: true, message: "Paid: registration updated." });
    expect(await dates()).toEqual(["2027-03-06", "2027-03-13"]);
    // REC: ALL Season only, so no dates or 2nd Games are offered, and they're refused.
    await db.pool.query("update scenic_teams set level = 'REC' where id = $1", [copy]);
    expect((await leagueEntry(db.pool, lp, copy)).options).toEqual([]);
    expect(await addLeagueDates(deps, jo, lp, copy, { allSeason: false, days: [{ date: "2027-03-06", kind: "single_2nd" }] }, BASE)).toMatchObject({
      ok: false,
      message: expect.stringContaining("ALL Season only"),
    });
  });

  it("no Stripe ready: with a fee, nothing is registered (it waits in the cart); with none, it registers at once", async () => {
    const s = fakeStripe();
    const tid = await team();
    const no = { ok: false, message: expect.stringContaining("Card payments aren't available") };
    expect(await registerOrPay({ pool: db.pool, stripe: null, now: () => now }, jo, org, tid, pid, ALL, BASE)).toMatchObject(no);
    // Connected but Stripe still needs details: the same.
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled) values ('scenic-city', false, 'acct_league', 'Dee X', false)",
    );
    const t2 = await team();
    expect(await registerOrPay({ pool: db.pool, stripe: s.api, now: () => now }, jo, org, t2, pid, ALL, BASE)).toMatchObject(no);
    expect(await regOf(tid)).toBeNull();
    await db.pool.query("update scenic_program_options set fee_cents = 0 where program_id = $1", [pid]);
    await db.pool.query("update scenic_programs set fee_cents = 0 where id = $1", [pid]);
    expect(await registerOrPay({ pool: db.pool, stripe: null, now: () => now }, jo, org, tid, pid, ALL, BASE)).toMatchObject({
      ok: true,
      division: "Boys 3rd–4th · 4th REC · Pool A",
    });
    expect(s.checkouts).toEqual([]);
  });

  it("Stripe ready: off to Checkout; registered only once Stripe says it's paid; once only; card fee added when the team pays it", async () => {
    const s = fakeStripe();
    const deps = { pool: db.pool, stripe: s.api, now: () => now };
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled) values ('scenic-city', false, 'acct_league', 'Dee X', true)",
    );
    const tid = await team();
    expect(await registerOrPay(deps, dee, org, tid, pid, ALL, BASE)).toMatchObject({ ok: false }); // not East Ridge's manager
    const r = await registerOrPay(deps, jo, org, tid, pid, ALL, BASE);
    const id = String((r as { pay: string }).pay.split("cs_test_")[1]); // our payment's id
    const cs = `cs_test_${id}`;
    expect(r).toEqual({ ok: true, pay: `https://checkout.stripe.test/${cs}` });
    expect(s.checkouts[0]).toMatchObject({
      account: "acct_league", // the League's own Stripe account
      lines: [{ name: "Winter League 2027: 4B East Ridge TBD, ALL Season", cents: 15000 }], // the organization pays the card fee
      successUrl: `${BASE}/stripe/paid?p=${id}&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${BASE}/org/${org}/teams/${tid}?paid=cancelled&tab=register`,
    });
    expect(await regOf(tid)).toBeNull(); // not registered yet

    // Back before it's paid: still not registered. A wrong session: not found.
    expect(await confirmPayment(deps, id, cs)).toMatchObject({ ok: true, registered: false });
    expect(await confirmPayment(deps, id, "cs_test_x9")).toMatchObject({ ok: false, message: "That payment wasn't found." });
    expect(await regOf(tid)).toBeNull();

    s.paid.add(cs);
    expect(await confirmPayment(deps, id, cs)).toEqual({
      ok: true,
      booked: { allSeason: true, days: [] },
      registered: true,
      teamPage: `/org/${org}/teams/${tid}`,
      message: "Paid and registered: Boys 3rd–4th · 4th REC · Pool A.",
      paidNow: { programId: pid, org }, // its invoice is emailed (once)
    });
    expect(await regOf(tid)).toMatchObject({ paid: true, by: "Jo X" });
    expect(await confirmPayment(deps, id, cs)).toMatchObject({ ok: true, registered: true, message: "Paid and registered." });
    expect((await db.pool.query("select count(*)::int as n from scenic_registrations")).rows[0].n).toBe(1);

    // Already registered: nothing more to pay, so it says so (no Checkout).
    expect(await registerOrPay(deps, jo, org, tid, pid, ALL, BASE)).toMatchObject({ ok: false, message: "Already registered for ALL Season." });

    // The team pays the card fee: it's its own line.
    await db.pool.query("update org_stripe set fee_payer = 'team'");
    const t2 = await team();
    expect(await registerOrPay(deps, jo, org, t2, pid, ALL, BASE)).toMatchObject({ ok: true, pay: expect.any(String) });
    expect(s.checkouts[1].lines).toEqual([
      { name: "Winter League 2027: 4B East Ridge TBD 2, ALL Season", cents: 15000 }, // the second TBD team's name
      { name: "Card processing", cents: cardFee(15000) },
    ]);
  });

  it("paid, but the team can't be registered now: kept as failed with why (for a refund)", async () => {
    const s = fakeStripe();
    const deps = { pool: db.pool, stripe: s.api, now: () => now };
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled) values ('scenic-city', false, 'acct_league', 'Dee X', true)",
    );
    const tid = await team();
    const r = (await registerOrPay(deps, jo, org, tid, pid, ALL, BASE)) as { pay: string };
    const cs = r.pay.split("/").at(-1)!;
    await db.pool.query("delete from scenic_divisions where program_id = $1", [pid]);
    s.paid.add(cs);
    expect(await confirmPayment(deps, cs.slice("cs_test_".length), cs)).toMatchObject({ ok: false, message: expect.stringContaining("Paid, but not registered") });
    expect((await db.pool.query("select status, error from registration_payments")).rows[0]).toMatchObject({ status: "failed" });
    expect(await regOf(tid)).toBeNull();
  });

  it("Stripe's notice registers a paid team even if its manager never came back; other notices are ignored", async () => {
    const s = fakeStripe();
    const deps = { pool: db.pool, stripe: s.api, now: () => now };
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled) values ('scenic-city', false, 'acct_league', 'Dee X', true)",
    );
    const tid = await team();
    const r = (await registerOrPay(deps, jo, org, tid, pid, ALL, BASE)) as { pay: string };
    const cs = r.pay.split("/").at(-1)!;
    const ref = cs.slice("cs_test_".length);
    const notice = (type: string, metadata: Record<string, string> | null = { courtcaptain_payment: ref }) => ({
      type,
      account: "acct_league",
      data: { object: { id: cs, object: "checkout.session", metadata } },
    });
    expect(await handleStripeEvent(deps, notice("customer.created"))).toBe("ignored");
    expect(await handleStripeEvent(deps, notice("checkout.session.completed", null))).toBe("not ours");
    // A notice saying it's paid when Stripe says it isn't: not registered.
    expect(await handleStripeEvent(deps, notice("checkout.session.completed"))).toBe("not paid yet");
    expect(await regOf(tid)).toBeNull();
    // Someone else's payment id with this session: not found.
    expect(await handleStripeEvent(deps, notice("checkout.session.completed", { courtcaptain_payment: "999999" }))).toMatch(/not registered/);
    s.paid.add(cs);
    expect(await handleStripeEvent(deps, notice("checkout.session.completed"))).toBe("registered");
    expect(await regOf(tid)).toMatchObject({ paid: true });
    // Stripe sends it again, and the manager comes back too: still once.
    expect(await handleStripeEvent(deps, notice("checkout.session.completed"))).toBe("registered");
    expect(await confirmPayment(deps, ref, cs)).toMatchObject({ ok: true, registered: true });
    expect((await db.pool.query("select count(*)::int as n from scenic_registrations")).rows[0].n).toBe(1);
  });
  it("Register ALL with Stripe ready: the total in its confirmation, one payment for the checked teams, registered once paid", async () => {
    const s = fakeStripe();
    const deps = { pool: db.pool, stripe: s.api, now: () => now };
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled, fee_payer) values ('scenic-city', false, 'acct_league', 'Dee X', true, 'team')",
    );
    const [t1, t2] = [await team(), await team()];
    const to = (await payee(db.pool, s.api))!;
    const pay = {
      feePayer: to.fee_payer,
      record: (q: import("pg").PoolClient, teams: Parameters<typeof insertPayment>[2]["teams"]) =>
        insertPayment(q, to, { programId: pid, teamOrg: org, teams, startedBy: "Jo X", now }),
    };
    // The confirmation: each team's price and who pays the card fee; nothing kept.
    const plan = await registerAllOrgTeams(deps, jo, org, pid, true, undefined, pay);
    expect(plan).toMatchObject({ ok: true, payer: "team", teams: [{ cents: 15000 }, { cents: 15000 }] });
    expect((await db.pool.query("select count(*)::int n from registration_payments")).rows[0].n).toBe(0);
    // Register: one payment for both, nothing registered (and no Register ALL batch) until it's paid.
    const r = await registerAllOrgTeams(deps, jo, org, pid, false, [t1, t2], pay);
    if (!r.ok || !r.paymentId) throw new Error(JSON.stringify(r));
    expect(r.batchId).toBeNull();
    expect(await regOf(t1)).toBeNull();
    const url = await openCheckout(deps, r.paymentId, BASE, `/org/${org}?open=register&paid=cancelled`);
    expect(s.checkouts[0].lines.map((l) => l.cents)).toEqual([15000, 15000, cardFee(30000)]);
    const cs = url.split("/").at(-1)!;
    s.paid.add(cs);
    expect(await confirmPayment(deps, r.paymentId, cs)).toMatchObject({ ok: true, registered: true, message: "Paid and registered 2 teams." });
    expect(await regOf(t1)).toMatchObject({ paid: true });
    expect(await regOf(t2)).toMatchObject({ paid: true });
  });
  it("refunds: the League's Owners refund any amount up to what's left; full turns Paid off; a deleted team's payment stays", async () => {
    const s = fakeStripe();
    const deps = { pool: db.pool, stripe: s.api, now: () => now };
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled) values ('scenic-city', false, 'acct_league', 'Dee X', true)",
    );
    const tid = await team();
    const r = (await registerOrPay(deps, jo, org, tid, pid, ALL, BASE)) as { pay: string };
    const cs = r.pay.split("/").at(-1)!;
    const id = cs.slice("cs_test_".length);
    s.paid.add(cs);
    await confirmPayment(deps, id, cs);

    // Only Scenic City's Owners.
    expect(await cardPayments(db.pool, dee, pid, false)).toBeNull();
    expect(await refundPayment(deps, jo, id, 100)).toMatchObject({ ok: false });
    await grant(db.pool, "9913694 scenic-city Owner");
    expect(await cardPayments(db.pool, dee, pid, false)).toMatchObject([
      { id, paidCents: 15000, refundedCents: 0, status: "registered", teams: [{ name: "4B East Ridge TBD", state: "registered" }], stripe: { payment: null, url: null } },
    ]);
    // Its reference in Stripe: asked once, Owners only (a hiccup is asked again).
    let asked = 0;
    const withDetails = (fail = false) => ({
      pool: db.pool,
      stripe: {
        ...s.api,
        paymentDetails: async () => {
          asked++;
          if (fail) throw new Error("down");
          return { payment: "pi_test_1", card: "Visa ending 4242 · Apple Pay" };
        },
      },
    });
    await fillStripeRefs(withDetails(), jo, [pid]);
    expect(asked).toBe(0);
    await fillStripeRefs(withDetails(true), dee, [pid]);
    await fillStripeRefs(withDetails(), dee, [pid]);
    await fillStripeRefs(withDetails(), dee, [pid]);
    expect(asked).toBe(2);
    expect((await cardPayments(db.pool, dee, pid, false))![0].stripe).toEqual({
      payment: "pi_test_1",
      card: "Visa ending 4242 · Apple Pay",
      url: "https://dashboard.stripe.com/acct_league/test/payments/pi_test_1",
    });

    expect(await refundPayment(deps, dee, id, 20000)).toEqual({ ok: false, message: "At most $150.00 is left to refund." });
    expect(await refundPayment(deps, dee, id, 0)).toMatchObject({ ok: false });
    expect(await refundPayment(deps, dee, id, 5000)).toEqual({ ok: true, left: 10000 });
    expect(s.refunds[0]).toEqual({ account: "acct_league", sessionId: cs, cents: 5000, key: `cc-refund-${id}-0-5000` });
    expect(await regOf(tid)).toMatchObject({ paid: true }); // part refunded: still paid
    expect(await refundPayment(deps, dee, id, 10000)).toEqual({ ok: true, left: 0 });
    expect((await db.pool.query("select paid, paid_set_by from scenic_registrations")).rows[0]).toEqual({ paid: false, paid_set_by: "Refunded by Dee X" });
    expect(await refundPayment(deps, dee, id, 100)).toEqual({ ok: false, message: "It's already refunded in full." });
    expect(await cardPayments(db.pool, dee, pid, false)).toMatchObject([{ refundedCents: 15000, refunds: [{ cents: 5000 }, { cents: 10000 }] }]);

    // Deleting the team (not on the schedule) keeps its payment, by name.
    expect(await deleteOrgTeam(deps, jo, org, tid)).toEqual({ ok: true });
    expect(await cardPayments(db.pool, dee, pid, false)).toMatchObject([{ id, teams: [{ name: "4B East Ridge TBD", state: "deleted" }] }]);
  });
  it("refund and cancel the registration together; a team on the schedule can't be (nothing refunded)", async () => {
    const s = fakeStripe();
    const deps = { pool: db.pool, stripe: s.api, now: () => now };
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled) values ('scenic-city', false, 'acct_league', 'Dee X', true)",
    );
    await grant(db.pool, "9913694 scenic-city Owner");
    const tid = await team();
    const r = (await registerOrPay(deps, jo, org, tid, pid, ALL, BASE)) as { pay: string };
    const cs = r.pay.split("/").at(-1)!;
    const id = cs.slice("cs_test_".length);
    s.paid.add(cs);
    await confirmPayment(deps, id, cs);
    const copy = (await db.pool.query<{ id: string }>("select team_id::text as id from registration_payment_teams where payment_id = $1", [id])).rows[0].id;

    // On the schedule: refused, nothing refunded, still registered.
    await db.pool.query(
      `insert into scenic_matchups (program_id, division_id, day, team_a, team_b, home_side, created_by)
       select $1, d.id, '2027-01-09', $2, null, 'a', 't' from scenic_divisions d where d.program_id = $1 limit 1`,
      [pid, copy],
    );
    expect(await refundPayment(deps, dee, id, 15000, copy)).toMatchObject({ ok: false, message: expect.stringMatching(/on the schedule.*Nothing was refunded/) });
    expect(s.refunds).toEqual([]);
    expect(await regOf(tid)).toMatchObject({ paid: true });

    // Off the schedule: refunded and withdrawn together; its payment then shows as Withdrawn.
    await db.pool.query("delete from scenic_matchups");
    expect(await refundPayment(deps, dee, id, 15000, copy)).toEqual({ ok: true, left: 0, withdrawn: true });
    expect(s.refunds).toHaveLength(1);
    expect(await regOf(tid)).toBeNull();
    expect(await cardPayments(db.pool, dee, pid, false)).toMatchObject([{ id, refundedCents: 15000, teams: [{ state: "withdrawn" }] }]);
  });
  it("an organization's own ALL Season price is what it's charged; Pay later registers it without paying by card", async () => {
    const s = fakeStripe();
    const deps = { pool: db.pool, stripe: s.api, now: () => now };
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled) values ('scenic-city', false, 'acct_league', 'Dee X', true)",
    );
    // Only a Director of Events makes groups and tags organizations.
    expect(await savePriceGroup(deps, jo, pid, null, { name: "Partners", allSeason: "100", payLater: false })).toMatchObject({ ok: false });
    expect(await savePriceGroup(deps, dee, pid, null, { name: "Partners", allSeason: "abc", payLater: false })).toMatchObject({ ok: false });
    const g = await savePriceGroup(deps, dee, pid, null, { name: "Partners", allSeason: "$100", payLater: false });
    if (!g.ok) throw new Error(g.message);
    expect(await savePriceGroup(deps, dee, pid, null, { name: "partners", allSeason: "", payLater: true })).toEqual({
      ok: false,
      message: "There's already a group with that name.",
    });
    expect(await tagOrgs(deps, jo, pid, [org], g.id)).toMatchObject({ ok: false });
    expect(await tagOrgs(deps, dee, pid, [org], g.id)).toEqual({ ok: true });
    const t1 = await team();
    // The team page shows its group's price, and it's charged that.
    const shown = (await teamPrograms(deps, jo, org, t1))!.programs[0].options.find((o) => o.kind === "all_season");
    expect(shown?.feeCents).toBe(10000);
    expect(await registerOrPay(deps, jo, org, t1, pid, ALL, BASE)).toMatchObject({ ok: true, pay: expect.any(String) });
    expect(s.checkouts[0].lines).toEqual([{ name: "Winter League 2027: 4B East Ridge TBD, ALL Season", cents: 10000 }]);

    // The group changed to Pay later (standard price): asked first; Pay later registers at once, no Checkout, not paid.
    expect(await savePriceGroup(deps, dee, pid, g.id, { name: "Invited", allSeason: "", payLater: true })).toEqual({ ok: true, id: g.id });
    const t2 = await team();
    expect(await registerOrPay(deps, jo, org, t2, pid, ALL, BASE)).toEqual({ ok: true, choose: { cents: 15000, card: 0 } });
    expect(await regOf(t2)).toBeNull(); // nothing yet
    expect(await registerOrPay(deps, jo, org, t2, pid, ALL, BASE, "later")).toMatchObject({ ok: true, division: expect.any(String) });
    expect(s.checkouts).toHaveLength(1);
    expect(await regOf(t2)).toMatchObject({ paid: false });
    // Group deleted: untagged, the standard price paid by card again.
    expect(await deletePriceGroup(deps, dee, pid, g.id)).toEqual({ ok: true });
    const t3 = await team();
    expect(await registerOrPay(deps, jo, org, t3, pid, ALL, BASE)).toMatchObject({ ok: true, pay: expect.any(String) });
    expect(s.checkouts[1].lines[0].cents).toBe(15000);
  });
  it("invoices: a Pay later registration has a balance due; paying it by card marks the team Paid; the email says which", async () => {
    const s = fakeStripe();
    const deps = { pool: db.pool, stripe: s.api, now: () => now };
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled) values ('scenic-city', false, 'acct_league', 'Dee X', true)",
    );
    await db.pool.query("update users set email = 'jo@example.com' where coach_id = '5550001'");
    const g = await savePriceGroup(deps, dee, pid, null, { name: "Invited", allSeason: "120", payLater: true });
    if (!g.ok) throw new Error(g.message);
    await tagOrgs(deps, dee, pid, [org], g.id);
    const tid = await team();
    // Asked first (Pay later group); "card" would go to Stripe; "later" registers now.
    expect(await registerOrPay(deps, jo, org, tid, pid, ALL, BASE)).toEqual({ ok: true, choose: { cents: 12000, card: 0 } });
    expect(await registerOrPay(deps, jo, org, tid, pid, ALL, BASE, "later")).toMatchObject({ ok: true, division: expect.any(String) });

    const inv = await buildInvoice(db.pool, pid, org);
    expect(inv).toMatchObject({
      from: expect.stringContaining("Scenic City"),
      orgName: "East Ridge Parks & Rec",
      payLater: true,
      totalCents: 12000,
      paidCents: 0,
      dueCents: 12000,
      lines: [{ team: "4B East Ridge TBD", what: "ALL Season", cents: 12000, paid: false }],
    });
    // The League's Registrations show its group's price too (not the standard $150).
    const shown = (await getProgram(deps, dee, pid))!.divisionList[0].groups.flatMap((x) => x.pools.flatMap((p) => p.teams));
    expect(shown[0]).toMatchObject({ entry: { feeCents: 12000 } });
    // Only its managers and the League's Owners see it.
    expect(await invoiceFor(db.pool, dee, pid, org)).toBeNull();
    expect(await invoiceFor(db.pool, jo, pid, org)).toMatchObject({ dueCents: 12000 });
    expect(await openInvoices(db.pool, jo, org)).toHaveLength(1);
    const mail = (await invoiceEmail(db.pool, pid, org, "https://app.test"))!;
    expect(mail.to).toEqual(["jo@example.com"]);
    expect(mail.subject).toContain("PAY LATER");
    // Pay later: due 30 days after it was registered (Nov 2), not now.
    expect(mail.subject).toContain("due Dec 2");
    expect(mail.text).toContain("Due: December 2, 2026");
    expect(inv).toMatchObject({ dueOn: "2026-12-02", lines: [{ dueOn: "2026-12-02" }] });
    expect(mail.text).toContain(`Balance due: $120.00`);
    // The League's Owners see every organization's on the program: DUE until its date, then PAST DUE (a warning on Home for
    // them and for the organization); nobody else sees the list.
    const owen = person("5550009", "Owen");
    await db.pool.query("insert into users (coach_id, first_name, last_name, cell) values ('5550009', 'Owen', 'X', '4235550009')");
    await grant(db.pool, "5550009 scenic-city Owner");
    expect(await programInvoices(db.pool, jo, pid)).toBeNull();
    expect(await programInvoices(db.pool, dee, pid)).toBeNull(); // an Admin, not an Owner
    const list = (await programInvoices(db.pool, owen, pid))!;
    expect(list).toMatchObject({ invoices: [{ org, dueCents: 12000 }], others: { teams: 0, unpaid: 0 } });
    expect(invoiceStatus(list.invoices[0], "2026-12-02")).toBe("DUE"); // the day itself
    expect(invoiceStatus(list.invoices[0], "2026-12-03")).toBe("PAST DUE");
    const [dec2, dec3] = [new Date("2026-12-02T17:00:00Z"), new Date("2026-12-03T17:00:00Z")];
    expect(await pastDueInvoices(db.pool, owen, "scenic-city", dec2)).toEqual([]);
    expect(await pastDueInvoices(db.pool, owen, "scenic-city", dec3)).toMatchObject([{ org, dueOn: "2026-12-02" }]);
    expect(await pastDueInvoices(db.pool, jo, org, dec3)).toMatchObject([{ org }]);
    expect(await pastDueInvoices(db.pool, jo, "scenic-city", dec3)).toEqual([]); // not the League's Owner
    expect(await pastDueInvoices(db.pool, person("5550088", "Nat"), org, dec3)).toEqual([]);
    expect(mail.text).toContain(`https://app.test/invoice/${org}/${pid}`);

    // Pay it by card: one Checkout for the unpaid team; marked Paid once Stripe says so.
    const r = await payInvoice(deps, jo, pid, org, BASE);
    if (!r.ok) throw new Error(r.message);
    expect(s.checkouts[0].lines).toEqual([{ name: "Winter League 2027: 4B East Ridge TBD", cents: 12000 }]);
    expect(s.checkouts[0].cancelUrl).toBe(`${BASE}/invoice/${org}/${pid}?paid=cancelled`);
    const cs = r.pay!.split("/").at(-1)!;
    s.paid.add(cs);
    expect(await confirmPayment(deps, cs.slice("cs_test_".length), cs)).toEqual({
      ok: true,
      registered: true,
      teamPage: `/invoice/${org}/${pid}`,
      message: "Paid: the invoice is updated.",
      paidNow: { programId: pid, org },
    });
    expect(await buildInvoice(db.pool, pid, org)).toMatchObject({ paidCents: 12000, dueCents: 0, dueOn: null, lines: [{ paid: true, paidBy: "Card (Stripe)", dueOn: null }] });
    expect(await openInvoices(db.pool, jo, org)).toEqual([]);
    expect(invoiceStatus((await programInvoices(db.pool, owen, pid))!.invoices[0], "2027-01-01")).toBe("PAID");
    expect(await pastDueInvoices(db.pool, owen, "scenic-city", dec3)).toEqual([]);
    expect((await invoiceEmail(db.pool, pid, org, "https://app.test"))!.subject).toContain("PAID");
    expect(await payInvoice(deps, jo, pid, org, BASE)).toEqual({ ok: false, message: "Nothing is due on this invoice." });
  });

  // Registration discounts (Earl, Dec 26, 2026; lib/registration-discounts): the teams in one checkout, or the paying
  // organization's Discount Group; the better one, kept on each registration for its invoice.
  const tier = (n: number, pct: number) =>
    db.pool.query("insert into registration_discount_tiers (org, min_teams, percent, set_by) values ('scenic-city', $1, $2, 'Dee X')", [n, pct]);
  const inGroup = async (name: string, pct: number) => {
    const g = await db.pool.query<{ id: string }>("insert into discount_groups (org, name, percent, set_by) values ('scenic-city', $1, $2, 'Dee X') returning id::text", [name, pct]);
    await db.pool.query("insert into discount_group_members (group_id, org, member_org, added_by) values ($1, 'scenic-city', $2, 'Dee X')", [g.rows[0].id, org]);
  };

  it("discount math: the best tier reached or the group, whichever is more; whole cents", async () => {
    const { pickDiscount, discounted } = await import("../discount-rules");
    const rules = { tiers: [{ minTeams: 3, percent: 10 }, { minTeams: 5, percent: 15 }], group: null };
    expect(pickDiscount(rules, 2)).toBeNull();
    expect(pickDiscount(rules, 3)).toEqual({ percent: 10, label: "3+ teams: 10% off" });
    expect(pickDiscount(rules, 7)).toEqual({ percent: 15, label: "5+ teams: 15% off" });
    expect(pickDiscount({ ...rules, group: { name: "Partners", percent: 12 } }, 3)).toEqual({ percent: 12, label: "Partners: 12% off" });
    expect(pickDiscount({ ...rules, group: { name: "Partners", percent: 12 } }, 5)).toEqual({ percent: 15, label: "5+ teams: 15% off" });
    expect(pickDiscount({ tiers: [], group: { name: "Partners", percent: 20 } }, 1)).toEqual({ percent: 20, label: "Partners: 20% off" });
    expect(discounted(12500, 15)).toBe(10625);
    expect(discounted(7500, 33)).toBe(5025);
    expect(discounted(7500, null)).toBe(7500);
  });

  it("Register ALL: a team-count tier lowers each team's price, Stripe's lines say why, the card fee is on the lower total", async () => {
    const s = fakeStripe();
    const deps = { pool: db.pool, stripe: s.api, now: () => now };
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled, fee_payer) values ('scenic-city', false, 'acct_league', 'Dee X', true, 'team')",
    );
    await tier(2, 10);
    await tier(3, 20);
    const [t1, t2] = [await team(), await team()];
    const to = (await payee(db.pool, s.api))!;
    const pay = {
      feePayer: to.fee_payer,
      record: (q: import("pg").PoolClient, teams: Parameters<typeof insertPayment>[2]["teams"], discount: Parameters<typeof insertPayment>[2]["discount"]) =>
        insertPayment(q, to, { programId: pid, teamOrg: org, teams, startedBy: "Jo X", now, discount }),
    };
    const plan = await registerAllOrgTeams(deps, jo, org, pid, true, undefined, pay);
    expect(plan).toMatchObject({
      ok: true,
      teams: [{ cents: 13500, fullCents: 15000 }, { cents: 13500, fullCents: 15000 }],
      discount: { percent: 10, label: "2+ teams: 10% off", savedCents: 3000 },
      discountRules: { tiers: [{ minTeams: 2, percent: 10 }, { minTeams: 3, percent: 20 }], group: null },
    });
    // Only one team checked: no tier reached, full price.
    const one = await registerAllOrgTeams(deps, jo, org, pid, false, [t1], pay);
    if (!one.ok || !one.paymentId) throw new Error(JSON.stringify(one));
    expect(one.discount).toBeNull();
    await openCheckout(deps, one.paymentId, BASE, "/x");
    expect(s.checkouts[0].lines.map((l) => l.cents)).toEqual([15000, cardFee(15000)]);
    // Both: 10% off each, said on Stripe's lines; the card fee on $270.
    const r = await registerAllOrgTeams(deps, jo, org, pid, false, [t1, t2], pay);
    if (!r.ok || !r.paymentId) throw new Error(JSON.stringify(r));
    const url = await openCheckout(deps, r.paymentId, BASE, "/x");
    expect(s.checkouts[1].lines).toEqual([
      { name: "Winter League 2027: 4B East Ridge TBD 1, ALL Season (2+ teams: 10% off)", cents: 13500 },
      { name: "Winter League 2027: 4B East Ridge TBD 2, ALL Season (2+ teams: 10% off)", cents: 13500 },
      { name: "Card processing", cents: cardFee(27000) },
    ]);
    const cs = url.split("/").at(-1)!;
    s.paid.add(cs);
    expect(await confirmPayment(deps, r.paymentId, cs)).toMatchObject({ ok: true, registered: true });
    // Kept on each registration: the invoice shows the lower price, paid.
    const inv = await buildInvoice(db.pool, pid, org);
    expect(inv?.lines.map((l) => [l.cents, l.paid, l.what])).toEqual([
      [13500, true, "ALL Season (2+ teams: 10% off)"],
      [13500, true, "ALL Season (2+ teams: 10% off)"],
    ]);
  });

  it("a Discount Group: one team gets its percent; with a tier too, the better one only; Pay later keeps it for the invoice", async () => {
    const s = fakeStripe();
    const deps = { pool: db.pool, stripe: s.api, now: () => now };
    await db.pool.query(
      "insert into org_stripe (org, livemode, account_id, connected_by, charges_enabled) values ('scenic-city', false, 'acct_league', 'Dee X', true)",
    );
    await inGroup("Partners", 20);
    await tier(2, 25);
    const t1 = await team();
    expect(await registerOrPay(deps, jo, org, t1, pid, ALL, BASE)).toMatchObject({ ok: true, pay: expect.any(String) });
    expect(s.checkouts[0].lines).toEqual([{ name: "Winter League 2027: 4B East Ridge TBD, ALL Season (Partners: 20% off)", cents: 12000 }]);
    // Two teams: the tier's 25% beats the group's 20% (never both).
    const [a, b] = [await team(), await team()];
    const plan = await registerAllOrgTeams(deps, jo, org, pid, true, [a, b], null);
    expect(plan).toMatchObject({ ok: true, discount: { percent: 25, label: "2+ teams: 25% off" }, teams: [{ cents: 11250 }, { cents: 11250 }] });
    // Registered now (no card payment): kept on the registration, so the invoice is $120.
    const c = await team();
    expect(await registerOrgTeam(deps, jo, org, c, pid, ALL)).toMatchObject({ ok: true });
    const inv = await buildInvoice(db.pool, pid, org);
    expect(inv?.lines).toEqual([expect.objectContaining({ cents: 12000, paid: false, what: "ALL Season (Partners: 20% off)" })]);
  });
});

