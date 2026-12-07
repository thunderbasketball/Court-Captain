-- CourtGames (Earl, Dec 6): the organization picks each game's length and how many officials it takes (1 or 2);
-- no grade or level. Games already entered keep theirs and get the officials their grade gave (K and 1st: 1, else 2).
alter table outside_games add column if not exists officials smallint not null default 2 check (officials in (1, 2));
update outside_games set officials = case when grade <= 1 then 1 else 2 end where grade is not null;
alter table outside_games alter column grade drop not null;
alter table outside_games alter column level drop not null;

-- Every game an officials group schedules (as 258), its other league games' officials now as picked.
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
  -- CourtGames (258; 260: the organization picks 1 or 2 officials, no grade): at one of the organization's gyms, keyed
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
