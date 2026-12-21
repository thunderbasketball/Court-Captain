-- Followers on each team (Earl, Dec 20; lib/team-followers.ts): one row per device and League team it follows or belongs
-- to, as the team's staff (logged in), a family (a parent logged in, CourtPlayers) or a follower (☆ on the device, no
-- login). The device is a random id it keeps, stored only as a hash: no name, cell or email. A team's number counts the
-- devices seen in the last 60 days. Starts empty; counts from the day it goes live.
set local lock_timeout = '5s';
create table if not exists team_followers (
  device   text not null check (device ~ '^[0-9a-f]{64}$'),
  team_id  bigint not null references scenic_teams(id) on delete cascade,
  kind     text not null check (kind in ('staff', 'family', 'follow')),
  seen_at  timestamptz not null default now(),
  primary key (device, team_id)
);
create index if not exists team_followers_team on team_followers (team_id, seen_at);
alter table team_followers enable row level security;
revoke all on team_followers from anon, authenticated;
