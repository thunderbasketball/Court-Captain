-- Players written in (lib/written-in.ts; Earl, Dec 6): with a League game's score, its Scorer can say a team's players
-- were written in on the scoresheet (not on the printed roster), with details. Each is a roster error: a To Do warning
-- for the team's organization and the League (Owners and Admins) until one marks it fixed (who and when kept).
-- Additive: live-safe.

create table if not exists game_written_in (
  id             bigint generated always as identity primary key,
  matchup_id     bigint not null references scenic_matchups(id) on delete cascade,
  team_id        bigint not null references scenic_teams(id) on delete cascade,
  details        text not null check (char_length(details) between 1 and 500),
  reported_by    text not null,
  reported_by_id text references users(coach_id) on update cascade on delete set null,
  reported_at    timestamptz not null default now(),
  fixed_by       text,
  fixed_by_id    text references users(coach_id) on update cascade on delete set null,
  fixed_at       timestamptz
);
create index if not exists game_written_in_matchup on game_written_in (matchup_id);
create index if not exists game_written_in_open on game_written_in (team_id) where fixed_at is null;
alter table game_written_in enable row level security;
revoke all on game_written_in from anon, authenticated;
