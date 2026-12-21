-- Thunder's teams by season (Earl, Dec 21: Spring registration). Each team belongs to one of its Seasons (player_programs):
-- today's 23 to Winter 26/27. A Spring team is made new (starting PI 500) or advanced from a Winter team (its staff,
-- practice gyms and name come; never its roster; its PI comes as the starting PI, seeding Scenic City's Spring events).
-- fee_level_id: the Spring team's fee level (Local, Regional, National), which sets its players' fees. Additive: live-safe.
alter table teams add column if not exists program_id bigint references player_programs(id) on delete restrict;
alter table teams add column if not exists start_pi smallint check (start_pi is null or start_pi between 0 and 1000);
alter table teams add column if not exists advanced_from bigint references teams(id) on delete set null;
alter table teams add column if not exists fee_level_id bigint references program_fee_levels(id) on delete set null;
update teams set program_id = (select id from player_programs where org = 'thunder' and kind = 'Season' and name = 'Winter 26/27' order by id limit 1)
 where program_id is null;
create index if not exists teams_program on teams (program_id);
-- A name is now unique within its season (Winter's 4G Thunder Epps and Spring's can both be), not across all of Thunder.
alter table teams drop constraint if exists teams_name_key;
create unique index if not exists teams_season_name on teams (program_id, name) nulls not distinct;
