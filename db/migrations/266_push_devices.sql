-- Phone app notifications (Earl, Dec 16; lib/push.ts): each phone with the CourtCaptain app (mobile/) that allowed
-- notifications, by its Expo push token, and who is logged in on it. Saved when the app's website page reports it
-- (app/api/push), dropped when they log out there or Expo says the app is gone. Starts empty.
set local lock_timeout = '5s';
create table if not exists push_devices (
  token     text primary key check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$'),
  coach_id  text not null references users(coach_id) on delete cascade,
  platform  text not null check (platform in ('ios', 'android')),
  added_at  timestamptz not null default now(),
  seen_at   timestamptz not null default now()
);
create index if not exists push_devices_coach on push_devices (coach_id);
alter table push_devices enable row level security;
revoke all on push_devices from anon, authenticated;
