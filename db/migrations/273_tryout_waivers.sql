-- Registration waivers signed on the tryout form (Earl, Dec 21: Spring registration step 1; lib/waivers.ts). Each
-- player needs their player waivers, and each parent their parent waivers (Earl, Dec 21): one row per waiver signed,
-- for a player's tryout sign-up, `kind` player or parent, the parent who signed (their cell) and the name they typed,
-- the version of its words and when. Kept when they sign up again (a new row only for new words or another parent).
-- Additive: live-safe.
create table if not exists tryout_waivers (
  id          bigint generated always as identity primary key,
  signup_id   bigint not null references tryout_signups(id) on delete cascade,
  kind        text not null check (kind in ('player', 'parent')),
  waiver      text not null check (waiver ~ '^[a-z-]{2,30}$'),
  version     text not null check (length(version) <= 20),
  signer_cell text not null check (signer_cell ~ '^[0-9]{10}$'),
  signed_name text not null check (length(signed_name) between 2 and 80),
  signed_at   timestamptz not null default now(),
  unique (signup_id, waiver, version, signer_cell)
);
create index if not exists tryout_waivers_signer on tryout_waivers (signer_cell);
alter table tryout_waivers enable row level security;
revoke all on tryout_waivers from anon, authenticated;
