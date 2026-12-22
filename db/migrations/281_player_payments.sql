-- Spring rosters, step 3 part 1: paying the fee (Earl, Dec 22). Each fee has its number of payments (a payment plan:
-- Spring's Local 3, Regional 4, National 5; 1 = in full only), kept on the offer when it's made. Accepting starts 4 days
-- to make the 1st payment (pay_by); none by then: the offer is unpaid and the spot goes back to the Director. Each
-- payment is a row: by card on Thunder's Stripe account (pending until Stripe says paid), or cash, check or waived
-- (recorded by a Director of Programs). The 1st payment puts the player on the roster; a plan's later ones are
-- scheduled monthly from it (charged on the saved card: part 2). Additive: live-safe.
alter table program_fee_levels add column if not exists payments smallint not null default 1 check (payments between 1 and 12);
update program_fee_levels l set payments = case l.name when 'Local' then 3 when 'Regional' then 4 else 5 end
  from player_programs p
 where p.id = l.program_id and p.org = 'thunder' and p.name = 'Spring 2027' and l.name in ('Local', 'Regional', 'National');

alter table roster_offers add column if not exists payments smallint check (payments is null or payments between 1 and 12);
alter table roster_offers add column if not exists pay_by timestamptz;
alter table roster_offers drop constraint if exists roster_offers_status_check;
alter table roster_offers add constraint roster_offers_status_check
  check (status in ('offered', 'accepted', 'declined', 'expired', 'withdrawn', 'closed', 'unpaid'));

create table if not exists player_payments (
  id             bigint generated always as identity primary key,
  offer_id       bigint not null references roster_offers(id) on delete cascade,
  number         smallint not null check (number between 1 and 12), -- payment n of of_payments
  of_payments    smallint not null check (of_payments between 1 and 12),
  cents          integer not null check (cents >= 0),
  card_fee_cents integer not null default 0 check (card_fee_cents >= 0),
  method         text not null check (method in ('card', 'cash', 'check', 'waived')),
  status         text not null check (status in ('pending', 'paid', 'scheduled', 'failed', 'canceled')),
  due_on         date,
  livemode       boolean,
  account_id     text check (account_id is null or account_id ~ '^acct_[A-Za-z0-9]+$'),
  session_id     text,
  payment_intent text,
  card           text check (card is null or length(card) <= 80), -- "Visa ending 4242"
  customer       text, -- Stripe's customer on Thunder's account, with the saved card for a plan's later payments
  payment_method text,
  note           text check (note is null or length(note) <= 200),
  started_by     text not null,
  started_at     timestamptz not null,
  paid_at        timestamptz,
  recorded_by    text
);
create unique index if not exists player_payments_number on player_payments (offer_id, number) where status in ('paid', 'scheduled');
create index if not exists player_payments_offer on player_payments (offer_id);
create index if not exists player_payments_due on player_payments (due_on) where status = 'scheduled';
alter table player_payments enable row level security;
revoke all on player_payments from anon, authenticated;
