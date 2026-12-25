-- CourtUniforms step 4 (Earl, Dec 24, 2026): parents order uniforms and pay the Uniform fee by card in My family; a uniform
-- isn't ordered until it's paid (or a Director records cash, check or waived). A coach's "Needs a uniform" becomes "Ask the
-- parent to order". Adds only: two columns and one table. The live site ignores them until it gets the code.

alter table team_uniforms
  add column ask_parent_by text,
  add column ask_parent_at timestamptz;

-- Each uniform order's payment: card (Stripe Checkout on the organization's account), cash, check, waived, or free (no
-- Uniform fee set). Paid: the uniform goes on the next vendor order.
create table uniform_payments (
  id             bigint generated always as identity primary key,
  org            text not null default 'thunder',
  team_id        bigint not null references teams(id) on delete cascade,
  registrant_id  text not null,
  size           text,
  cents          integer not null check (cents >= 0),
  card_fee_cents integer not null default 0 check (card_fee_cents >= 0),
  method         text not null check (method in ('card', 'cash', 'check', 'waived', 'free')),
  status         text not null check (status in ('pending', 'paid', 'canceled')),
  livemode       boolean,
  account_id     text,
  session_id     text,
  payment_intent text,
  card           text,
  note           text,
  started_by     text not null,
  started_at     timestamptz not null,
  paid_at        timestamptz,
  recorded_by    text
);
create index uniform_payments_player on uniform_payments (team_id, registrant_id);

alter table uniform_payments enable row level security;
revoke all on uniform_payments from anon, authenticated;
