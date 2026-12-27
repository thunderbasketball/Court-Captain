-- Registration discounts at checkout (Earl, Dec 26, 2026; step 2): the discount a new registration got (its percent and
-- why, "3+ teams: 10% off"), so its invoice, added dates and refunds use the same price; and on card payments, each team's
-- full price and percent, and the discount's line.
-- Adds only: nullable columns. The live site ignores them until it gets the code.

alter table scenic_registrations
  add column discount_percent int check (discount_percent between 1 and 100),
  add column discount_label   text check (length(discount_label) <= 80);

alter table registration_payment_teams
  add column discount_percent int check (discount_percent between 1 and 100),
  add column full_cents       int check (full_cents >= 0);

alter table registration_payments
  add column discount_label text check (length(discount_label) <= 80);
