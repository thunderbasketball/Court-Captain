-- Payment plans: Change card and the expiring-card warning (Earl, Dec 24). Each payment keeps the card's expiry (the
-- last day of its month), so 👪 My family and the reminder emails warn when the saved card expires before the plan's last
-- payment. Change card saves a new card on the organization's Stripe account (charges nothing) for the payments left;
-- each change is one row, checked with Stripe when it comes back. Adds only: nothing the live site reads changes.
alter table player_payments add column if not exists card_expires date;

create table if not exists card_changes (
  id bigserial primary key,
  offer_id bigint not null references roster_offers (id) on delete cascade,
  livemode boolean not null,
  account_id text not null check (account_id ~ '^acct_[A-Za-z0-9]+$'),
  session_id text unique,
  card text check (card is null or length(card) <= 80),
  started_by text not null,
  started_at timestamptz not null,
  done_at timestamptz
);
create index if not exists card_changes_offer on card_changes (offer_id);
alter table card_changes enable row level security;
revoke all on card_changes from anon, authenticated;
