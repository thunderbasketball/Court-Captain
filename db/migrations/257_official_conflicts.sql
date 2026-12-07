-- Officials' team conflicts (lib/official-conflicts.ts; Earl, Dec 6): an official marks a League team they shouldn't
-- officiate (a family member on it, coaches it...) with what the conflict is. The officials group's assigners see it
-- on the board, and the server won't put them on that team's games. The official adds and removes their own. Additive:
-- live-safe.

create table if not exists official_conflicts (
  id        bigint generated always as identity primary key,
  coach_id  text not null references users(coach_id) on update cascade on delete cascade,
  team_id   bigint not null references scenic_teams(id) on delete cascade,
  reason    text not null check (char_length(reason) between 1 and 200),
  added_at  timestamptz not null default now(),
  unique (coach_id, team_id)
);
create index if not exists official_conflicts_team on official_conflicts (team_id);
alter table official_conflicts enable row level security;
revoke all on official_conflicts from anon, authenticated;
