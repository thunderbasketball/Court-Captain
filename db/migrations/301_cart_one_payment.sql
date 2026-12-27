-- One card payment for a whole cart (Earl, Dec 27, 2026): a cart with several organizations' teams, or several events,
-- pays in one Stripe checkout. Each organization and event still gets its own payment record (its invoice, discount and
-- refunds as before); the ones paid together point to the first, which holds the checkout and the card fee.
-- Adds only: a nullable column. The live site ignores it until it gets the code.

alter table registration_payments
  add column checkout_of bigint references registration_payments(id) on delete cascade;

create index registration_payments_checkout_of on registration_payments (checkout_of) where checkout_of is not null;
