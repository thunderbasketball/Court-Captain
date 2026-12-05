-- Head Coaches rate the officiating of each League game they played (lib/official-ratings.ts): 1 (worst) to 5 (best),
-- asked in a pop-up the next time they're in the app. Anonymous: who rated is kept only so each coach rates a game once,
-- and is never shown; the ratings are seen only by CourtCaptain's Owners while the data is checked. `officials`: who
-- was assigned to the game when it was rated. Additive: live-safe.

create table if not exists official_ratings (
  id          bigint generated always as identity primary key,
  matchup_id  bigint not null references scenic_matchups(id) on delete cascade,
  coach_id    text not null references users(coach_id) on update cascade on delete cascade,
  rating      smallint not null check (rating between 1 and 5),
  officials   text[] not null default '{}',
  rated_at    timestamptz not null default now(),
  unique (matchup_id, coach_id)
);
create index if not exists official_ratings_rated on official_ratings (rated_at);
alter table official_ratings enable row level security;
revoke all on official_ratings from anon, authenticated;
