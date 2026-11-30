-- Kindergarten and 1st Grade League teams may have 2 Assistant Coaches (lib/staff-limits.ts). A League team's second
-- Assistant Coach is kept as role 'AsstCoach2' (its one-per-role rule stays as it is); every read shows it as an
-- Assistant Coach.
alter table scenic_team_staff drop constraint if exists scenic_team_staff_role_check;
alter table scenic_team_staff add constraint scenic_team_staff_role_check check (role in ('AsstCoach', 'AsstCoach2', 'Manager', 'TeamParent'));
