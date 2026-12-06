-- Technical fouls and ejections (lib/game-incidents.ts; Earl, Dec 6): noted with a League game's score, optional. Each:
-- the game, the team, Technical or Ejection, who (a player or coach from the team's roster or staff, so a person's
-- ejections in the League can be counted for the suspension rules; or the bench or a fan), a short note, and who noted
-- it and when. Additive: live-safe.

create table if not exists game_incidents (
  id          bigint generated always as identity primary key,
  matchup_id  bigint not null references scenic_matchups(id) on delete cascade,
  team_id     bigint not null references scenic_teams(id) on delete cascade,
  kind        text not null check (kind in ('technical', 'ejection')),
  who         text not null check (who in ('player', 'coach', 'bench', 'fan')),
  person_key  text check (person_key is null or person_key ~ '^[lotc][0-9]{1,18}$'), -- l/o/t: a player (League, organization, Thunder roster); c: a coach's id
  person_name text check (char_length(person_name) <= 80),
  note        text check (char_length(note) <= 200),
  noted_by    text not null,
  noted_by_id text references users(coach_id) on update cascade on delete set null,
  noted_at    timestamptz not null default now()
);
create index if not exists game_incidents_matchup on game_incidents (matchup_id);
create index if not exists game_incidents_person on game_incidents (person_key) where person_key is not null;
alter table game_incidents enable row level security;
revoke all on game_incidents from anon, authenticated;
