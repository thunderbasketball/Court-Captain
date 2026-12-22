-- A Season's own team levels (Earl, Dec 21): Winter's are REC and COMP, Spring's Local, Regional and National. A team
-- picks one of its Season's levels; its fee is the Season's fee of the same name. Scenic City's League still knows only
-- REC and COMP: teams.level keeps that (REC for a level that isn't REC or COMP; Spring events are open to any level),
-- and teams.season_level holds any other level (null: teams.level is the team's level). Additive: live-safe.
alter table player_programs add column if not exists team_levels text[] not null default '{REC,COMP}'
  check (cardinality(team_levels) between 1 and 6);
alter table teams add column if not exists season_level text check (season_level is null or length(season_level) between 1 and 20);

-- Spring 2027: its levels are its fees (Local, Regional, National); its teams take their fee's name as their level.
update player_programs p set team_levels = f.names
  from (select program_id, array_agg(name order by position) as names from program_fee_levels group by program_id) f
 where f.program_id = p.id and p.org = 'thunder' and p.kind = 'Season' and p.name = 'Spring 2027'
   and cardinality(f.names) between 1 and 6;
update teams t set season_level = l.name, level = 'REC'
  from program_fee_levels l join player_programs p on p.id = l.program_id
 where l.id = t.fee_level_id and t.program_id = p.id and p.name = 'Spring 2027' and l.name = any(p.team_levels)
   and l.name not in ('REC', 'COMP') and t.season_level is null;
