-- Phone notifications already sent (Earl, Dec 17; lib/push-reminders.ts): one row per person and reminder ("confirm:<day>",
-- "confirm-again:<day>", "change:<what changed>", "rate:<day>"), claimed before it's sent so none goes twice.
set local lock_timeout = '5s';
create table if not exists push_sent (
  coach_id  text not null references users(coach_id) on delete cascade,
  key       text not null check (length(key) between 3 and 120),
  sent_at   timestamptz not null default now(),
  primary key (coach_id, key)
);
alter table push_sent enable row level security;
revoke all on push_sent from anon, authenticated;
