-- Coaches confirm their week's games (lib/game-confirm.ts): within 96 hours of a Head or Assistant Coach's next published
-- game, their games this week pop up until they tap the green ✓. Each game they've seen is kept with what it was then
-- (day, time, court, opponent, home/away): a change to any of those pops it up again. Additive: live-safe.

create table if not exists coach_game_seen (
  coach_id    text not null references users(coach_id) on update cascade on delete cascade,
  matchup_id  bigint not null references scenic_matchups(id) on delete cascade,
  info        text not null,
  seen_at     timestamptz not null default now(),
  primary key (coach_id, matchup_id)
);
create index if not exists coach_game_seen_matchup on coach_game_seen (matchup_id);
alter table coach_game_seen enable row level security;
revoke all on coach_game_seen from anon, authenticated;
