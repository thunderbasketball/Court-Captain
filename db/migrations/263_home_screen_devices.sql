-- Home screen pop-up tracking (Earl, Dec 14; lib/home-screen.ts): one row per phone or tablet (a random id it keeps):
-- who was logged in on it last, how often the pop-up showed, the last choice (Got it, Not now, Installed), and when it
-- was first and last opened from the home screen icon. Starts empty; counts from the day it goes live.
set local lock_timeout = '5s';
create table if not exists home_screen_devices (
  device_id   text primary key check (device_id ~ '^[A-Za-z0-9-]{16,64}$'),
  coach_id    text references users(coach_id) on delete set null,
  kind        text not null check (kind in ('iphone', 'iphone-other', 'iphone-inapp', 'android', 'other')),
  first_seen  timestamptz not null default now(),
  shown_count int not null default 0,
  last_shown  timestamptz,
  choice      text check (choice in ('got_it', 'not_now', 'installed')),
  choice_at   timestamptz,
  app_first   timestamptz,
  app_last    timestamptz
);
alter table home_screen_devices enable row level security;
revoke all on home_screen_devices from anon, authenticated;
