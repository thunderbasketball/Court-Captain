-- CourtGames (lib/outside-games.ts; Earl, Dec 6): an organization that an officials group has accepted in CourtSync
-- (Fort Oglethorpe Recreation, whose other teams play in another league; an organization made just for this) enters
-- its other league's games one at a time: a court of its own gyms, the time, the grade and level. They go on the
-- group's Games to officiate board like League games (accept, Can't, availability, conflicts). game_officials gets a third kind of
-- game (game_key 'x<id>'). Additive; game_key is re-made with the new kind (same values for the others).

create table if not exists outside_games (
  id             bigint generated always as identity primary key,
  org            text not null references organizations(slug) on update cascade on delete cascade,
  officials_org  text not null references organizations(slug) on update cascade on delete cascade,
  grade          smallint not null check (grade between -1 and 12), -- -1 Pre-K, 0 K
  level          text not null check (level in ('REC', 'COMP')),
  starts_at      timestamptz not null,
  minutes        int not null default 55 check (minutes between 30 and 180),
  gym_id         bigint not null references gyms(id) on delete cascade,
  court_id       bigint references courts(id) on delete cascade, -- null: a gym with no courts set (the whole gym)
  added_by       text not null,
  added_by_id    text references users(coach_id) on update cascade on delete set null,
  added_at       timestamptz not null default now()
);
create index if not exists outside_games_org on outside_games (org, starts_at);
create index if not exists outside_games_officials on outside_games (officials_org, starts_at);
create index if not exists outside_games_gym on outside_games (gym_id, starts_at);
alter table outside_games enable row level security;
revoke all on outside_games from anon, authenticated;

-- CourtGames organizations ask an officials group themselves, and the group accepts (the reverse of a group asking a
-- League): who asked.
alter table officiating_partnerships add column if not exists asked_by_side text not null default 'officials'
  check (asked_by_side in ('officials', 'org'));

alter table game_officials add column if not exists outside_game_id bigint references outside_games(id) on delete cascade;
alter table game_officials drop constraint if exists game_officials_one_game;
alter table game_officials add constraint game_officials_one_game check (num_nonnulls(scrimmage_id, matchup_id, outside_game_id) = 1);
alter table game_officials drop column if exists game_key;
alter table game_officials add column game_key text
  generated always as (case when scrimmage_id is not null then 's' || scrimmage_id when matchup_id is not null then 'm' || matchup_id else 'x' || outside_game_id end) stored;
create index if not exists game_officials_key on game_officials (game_key);
create unique index if not exists game_officials_outside_spot on game_officials (outside_game_id, position) where outside_game_id is not null;
create unique index if not exists game_officials_outside_coach on game_officials (outside_game_id, coach_id) where outside_game_id is not null;

-- Every game an officials group schedules, now with other league games (and the league's name, last).
create or replace view officiated_games as
  select 's' || s.id as key, 'Scrimmage'::text as kind, s.id as scrimmage_id, null::bigint as matchup_id,
         s.officials_org, s.org, s.starts_at, s.minutes, s.place, nullif(coalesce(g.address, g.pin_address), '') as address,
         s.org || ':' || coalesce('g' || s.gym_id, 'p' || lower(s.place)) as gym,
         coalesce(s.home_name, (select name from teams where id = s.home_thunder_team_id),
                  (select name from org_teams where id = s.home_org_team_id), 'TBD') as home,
         coalesce(s.away_name, (select name from teams where id = s.away_thunder_team_id),
                  (select name from org_teams where id = s.away_org_team_id), 'TBD') as away,
         case when coalesce((select t.grade_sort from teams t where t.id = s.home_thunder_team_id),
                            (select o.grade from org_teams o where o.id = s.home_org_team_id), 99) <= 1 then 1 else 2 end as spots,
         null::text as league
    from scrimmages s left join gyms g on g.id = s.gym_id
   where s.officials_org is not null
  union all
  select 'm' || m.id, 'League', null, m.id,
         go.officials_org, p.org, (m.day + m.starts) at time zone 'America/New_York',
         coalesce(gd.minutes_override, p.game_minutes, 55), place.name, place.address,
         'L:' || place.gym_key,
         coalesce((select name from scenic_teams where id = case when coalesce(m.home_side, 'a') = 'a' then m.team_a else m.team_b end), 'TBD'),
         coalesce((select name from scenic_teams where id = case when coalesce(m.home_side, 'a') = 'a' then m.team_b else m.team_a end), 'TBD'),
         case when coalesce((select d.grade_high from scenic_divisions d where d.id = m.division_id), 99) <= 1 then 1 else 2 end, null::text
    from scenic_matchups m
    join scenic_programs p on p.id = m.program_id
    left join game_days gd on gd.day = m.day
    cross join lateral (
      select 'p' || c.gym_id as gym_key, pg.name || ' · ' || c.name as name, nullif(pg.address, '') as address
        from partner_courts c join partner_gyms pg on pg.id = c.gym_id
       where m.court_key ~ '^[0-9]+$' and c.id = m.court_key::bigint
      union all
      select 'o' || g.id, g.name || coalesce(' · ' || c.name, ''), nullif(coalesce(g.address, g.pin_address), '')
        from gyms g left join courts c on c.id::text = split_part(substr(m.court_key, 2), '-', 2)
       where m.court_key like 'o%' and g.id = split_part(substr(m.court_key, 2), '-', 1)::bigint
    ) place
    join gym_officials go on go.org = p.org and go.gym_key = place.gym_key
   where m.court_key is not null and m.starts is not null
  union all
  -- CourtGames (258): at one of the organization's gyms, keyed like a League game there ('L:o<gym>'), so the board shows
  -- them with that gym's League games and an official can work both back to back. Named by grade and level; the tag
  -- (league) is the organization's short name. One official for K and 1st, as for League games.
  select 'x' || x.id, 'Other league', null, null,
         x.officials_org, x.org, x.starts_at, x.minutes,
         g.name || coalesce(' · ' || c.name, ''), nullif(coalesce(g.address, g.pin_address), ''),
         'L:o' || x.gym_id,
         case x.grade when -1 then 'Pre-K' when 0 then 'K' when 1 then '1st' when 2 then '2nd' when 3 then '3rd' else x.grade || 'th' end
           || ' Grade ' || x.level,
         '', case when x.grade <= 1 then 1 else 2 end, coalesce(o.short_name, o.name)
    from outside_games x join gyms g on g.id = x.gym_id left join courts c on c.id = x.court_id join organizations o on o.slug = x.org;
revoke all on officiated_games from anon, authenticated;
