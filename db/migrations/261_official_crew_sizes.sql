-- Officials per game, set by each officials group (Earl, Dec 9): a number (1 to 3) for each grade, Pre-K to 12th. A grade it
-- hasn't set keeps the rule before 261: K and 1st (and Pre-K) 1 official, every other grade (or none known) 2. Used for
-- League games (the division's top grade) and scrimmages (the home team's grade); CourtGames keep the number picked per game.
create table if not exists official_crew_sizes (
  officials_org text not null references organizations(slug) on delete cascade,
  grade         smallint not null check (grade between -1 and 12),
  officials     smallint not null check (officials between 1 and 3),
  set_by        text not null,
  set_at        timestamptz not null default now(),
  primary key (officials_org, grade)
);
alter table official_crew_sizes enable row level security;
revoke all on official_crew_sizes from anon, authenticated;

-- A game's officials: the group's number for that grade, else the rule before 261.
create or replace function crew_size(officials_org text, grade int) returns int
  language sql stable as $$
    select coalesce((select c.officials from official_crew_sizes c where c.officials_org = $1 and c.grade = $2),
                    case when coalesce($2, 99) <= 1 then 1 else 2 end)::int
  $$;
revoke all on function crew_size(text, int) from anon, authenticated;

-- Each League's minimum officials per game for each grade (Earl, Dec 9: a program setting; the officials group may set
-- more, never fewer). A grade it hasn't set: the standard rule above.
create table if not exists program_crew_minimums (
  program_id bigint not null references scenic_programs(id) on delete cascade,
  grade      smallint not null check (grade between -1 and 12),
  officials  smallint not null check (officials between 1 and 3),
  set_by     text not null,
  set_at     timestamptz not null default now(),
  primary key (program_id, grade)
);
alter table program_crew_minimums enable row level security;
revoke all on program_crew_minimums from anon, authenticated;

-- A League game's officials: the officials group's number, but never under the League's minimum.
create or replace function league_crew_size(officials_org text, program_id bigint, grade int) returns int
  language sql stable as $$
    select greatest(crew_size($1, $3),
                    coalesce((select m.officials from program_crew_minimums m where m.program_id = $2 and m.grade = $3),
                             case when coalesce($3, 99) <= 1 then 1 else 2 end))::int
  $$;
revoke all on function league_crew_size(text, bigint, int) from anon, authenticated;

-- A third official's spot, and CourtGames with 3 officials.
alter table game_officials drop constraint if exists game_officials_position_check;
alter table game_officials add constraint game_officials_position_check check (position between 1 and 3);
alter table outside_games drop constraint if exists outside_games_officials_check;
alter table outside_games add constraint outside_games_officials_check check (officials between 1 and 3);

-- Every game an officials group schedules (as 260): its scrimmages' officials from crew_size, its League games' from
-- league_crew_size (never under the League's minimum).
create or replace view officiated_games as
  select 's' || s.id as key, 'Scrimmage'::text as kind, s.id as scrimmage_id, null::bigint as matchup_id,
         s.officials_org, s.org, s.starts_at, s.minutes, s.place, nullif(coalesce(g.address, g.pin_address), '') as address,
         s.org || ':' || coalesce('g' || s.gym_id, 'p' || lower(s.place)) as gym,
         coalesce(s.home_name, (select name from teams where id = s.home_thunder_team_id),
                  (select name from org_teams where id = s.home_org_team_id), 'TBD') as home,
         coalesce(s.away_name, (select name from teams where id = s.away_thunder_team_id),
                  (select name from org_teams where id = s.away_org_team_id), 'TBD') as away,
         crew_size(s.officials_org, coalesce((select t.grade_sort from teams t where t.id = s.home_thunder_team_id),
                                             (select o.grade from org_teams o where o.id = s.home_org_team_id))) as spots,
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
         league_crew_size(go.officials_org, m.program_id, (select d.grade_high from scenic_divisions d where d.id = m.division_id)), null::text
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
  -- CourtGames (258; 260: the organization picks 1 or 2 officials, no grade; 261: up to 3): at one of the organization's gyms, keyed
  -- like a League game there ('L:o<gym>'), so the board shows them with that gym's League games and an official can work
  -- both back to back. Named "Game" ("5th Grade COMP" for games entered before 260); the tag (league)
  -- is the organization's short name.
  select 'x' || x.id, 'Other league', null, null,
         x.officials_org, x.org, x.starts_at, x.minutes,
         g.name || coalesce(' · ' || c.name, ''), nullif(coalesce(g.address, g.pin_address), ''),
         'L:o' || x.gym_id,
         coalesce(case x.grade when -1 then 'Pre-K' when 0 then 'K' when 1 then '1st' when 2 then '2nd' when 3 then '3rd' else x.grade || 'th' end
           || ' Grade ' || x.level, x.level || ' game', 'Game'),
         '', x.officials, coalesce(o.short_name, o.name)
    from outside_games x join gyms g on g.id = x.gym_id left join courts c on c.id = x.court_id join organizations o on o.slug = x.org;
revoke all on officiated_games from anon, authenticated;
