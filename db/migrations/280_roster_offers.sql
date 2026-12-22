-- Spring rosters, step 2: offers (Earl, Dec 22). A Director of Programs puts a Spring tryout player on a team: an offer
-- to the family, open 4 days (expires_at), with the team's level fee (kept as offered). A parent on the player accepts
-- or declines in 👪 My family; the first answer counts. A player can hold several offers and accept up to two teams
-- (then their other open offers close). Accepted: on the team as "payment due" until they pay (step 3: then rostered).
-- status: offered, accepted, declined, expired (no answer in 4 days; set when next seen), withdrawn (by a Director),
-- closed (two teams accepted elsewhere). Additive: live-safe.
create table if not exists roster_offers (
  id          bigint generated always as identity primary key,
  team_id     bigint not null references teams(id) on delete cascade,
  registrant_id text not null check (registrant_id ~ '^tryout-[0-9]{1,18}$'),
  signup_id   bigint not null references tryout_signups(id) on delete cascade,
  fee_name    text check (fee_name is null or length(fee_name) <= 40),
  fee_cents   integer check (fee_cents is null or fee_cents >= 0),
  status      text not null default 'offered' check (status in ('offered', 'accepted', 'declined', 'expired', 'withdrawn', 'closed')),
  offered_by  text not null,
  offered_at  timestamptz not null,
  expires_at  timestamptz not null,
  answered_by text, -- the parent who answered, or the Director who withdrew it
  answered_at timestamptz
);
-- One live offer per team and player.
create unique index if not exists roster_offers_live on roster_offers (team_id, registrant_id) where status in ('offered', 'accepted');
create index if not exists roster_offers_player on roster_offers (registrant_id);
create index if not exists roster_offers_signup on roster_offers (signup_id);
alter table roster_offers enable row level security;
revoke all on roster_offers from anon, authenticated;
