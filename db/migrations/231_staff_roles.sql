-- Staff roles cleaned up (lib/staff-roles.ts): four Directors (Support, Programs, Officials, Events) with the staff roles
-- under them. A new area, 'assign' (the Officials Scheduler: assigns officials to games, not the officials list). The
-- Events area (open gyms, tryouts & trainings) became part of Development (practices). Additive: live-safe.

alter table director_areas drop constraint director_areas_area_check;
alter table director_areas add constraint director_areas_area_check
  check (area in ('players', 'teams', 'facilities', 'programs', 'officials', 'scheduling',
                  'uniforms', 'practices', 'events', 'support', 'scores', 'gate', 'assign'));

-- Whoever ran open gyms, tryouts & trainings now holds Development.
insert into director_areas (coach_id, org, area, granted_by, granted_at)
select coach_id, org, 'practices', granted_by, granted_at from director_areas where area = 'events'
on conflict do nothing;

-- Today's Officials Assigners are the Director of Officials: the list and the Scheduler part.
insert into director_areas (coach_id, org, area, granted_by, granted_at)
select coach_id, org, 'assign', granted_by, granted_at from director_areas where area = 'officials'
on conflict do nothing;
