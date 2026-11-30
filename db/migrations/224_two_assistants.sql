-- Kindergarten and 1st Grade teams may have 2 Assistant Coaches (SPEC.md section 13; the limits live in
-- lib/staff-limits.ts). Thunder's teams: still one person in each other role; the app counts Assistant Coaches.
drop index if exists team_staff_one_per_role;
create unique index team_staff_one_per_role on team_staff(team_id, role) where role <> 'AsstCoach';
