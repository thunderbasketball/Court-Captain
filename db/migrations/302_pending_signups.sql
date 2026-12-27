-- A new team waits, unmade, until it's paid (Earl, Dec 27, 2026): registering a new organization and its teams when
-- they cost something keeps only their details here (and holds the name for 7 days, while it can sit in a cart). Paying
-- makes the organization, its teams and staff, and registers them, in one step. Removed, or not paid in 7 days: nothing
-- was made. Only the person's own login is made first (so they can come back to it).
-- Adds only: a new table and a nullable column. The live site ignores them until it gets the code.

create table pending_signups (
  id            bigserial primary key,
  coach_id      text not null references users(coach_id) on delete cascade, -- who's registering (their cart)
  program_id    bigint not null references scenic_programs(id) on delete cascade,
  org_name      text not null check (length(org_name) between 1 and 60),
  payload       jsonb not null,                -- the organization, its teams, staff and picks (never a PIN)
  lines         jsonb not null,                -- each team's name and price when it was added (re-priced when paid)
  discount_label text check (length(discount_label) <= 80),
  created_at    timestamptz not null,
  expires_at    timestamptz not null,
  made_org      text references organizations(slug) on update cascade on delete set null, -- made once it's paid
  made_at       timestamptz
);
create index pending_signups_coach on pending_signups (coach_id) where made_at is null;
create index pending_signups_name on pending_signups (lower(org_name)) where made_at is null;
alter table pending_signups enable row level security;
revoke all on pending_signups from anon, authenticated;
revoke all on sequence pending_signups_id_seq from anon, authenticated;

alter table registration_payments
  add column signup_id bigint references pending_signups(id) on delete set null;
