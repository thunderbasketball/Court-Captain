-- Spring rosters, step 3 part 3 (Earl, Dec 24): refunds of team fee payments. Thunder's Owners refund a payment (by
-- card through Stripe, or recorded as given back in cash or check), up to what's left after the kept fees: the card fee
-- and a 10% admin fee of the fees collected (uniform and swag fees too, once a payment holds any). Each refund is one
-- row: how much, how, Stripe's refund id, who and when. Adds only: nothing the live site reads changes.
create table if not exists player_refunds (
  id bigserial primary key,
  payment_id bigint not null references player_payments (id) on delete restrict,
  cents integer not null check (cents > 0),
  method text not null check (method in ('card', 'cash', 'check')),
  refund_id text unique,                -- Stripe's re_… for a card refund
  note text check (note is null or length(note) <= 200),
  refunded_by text not null,
  refunded_at timestamptz not null
);
create index if not exists player_refunds_payment on player_refunds (payment_id);
alter table player_refunds enable row level security;
revoke all on player_refunds from anon, authenticated;
