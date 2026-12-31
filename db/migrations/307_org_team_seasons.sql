-- Seasons for every organization's teams (Earl, Dec 31): other organizations use the same Seasons as Thunder
-- (player_programs, kind 'Season': Winter 26/27, Spring 2027), so a Winter team isn't offered Spring events.
-- A team with no Season fits any event (as Thunder's). Today's teams are Winter 26/27's.
-- copied_from: the Winter team a Spring team was copied from (Create Spring teams, step 2), so it's copied once.
alter table org_teams add column if not exists season_id bigint references player_programs(id) on delete set null;
alter table org_teams add column if not exists copied_from bigint references org_teams(id) on delete set null;
create index if not exists org_teams_season on org_teams (season_id);
update org_teams set season_id = (select id from player_programs where org = 'thunder' and kind = 'Season' and name = 'Winter 26/27')
 where season_id is null and org <> 'thunder';
