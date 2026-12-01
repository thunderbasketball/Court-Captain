-- No more Admins (lib/staff-roles.ts, SPEC.md section 2): Owners, then Directors and their staff roles. Every Admin who
-- isn't an Owner becomes Director of Programs there (Registration, Development, Rosters, Uniforms; an organization only
-- uses the ones its features bring). Owners keep their Admin (it's part of being an Owner).

create temp table leaving_admins on commit drop as
  select r.coach_id, r.org from org_roles r
   where r.role = 'Admin'
     and not exists (select 1 from org_roles o where o.coach_id = r.coach_id and o.org = r.org and o.role = 'Owner');

-- Earl's choice: Mark Thomas (3946171) is Scenic City's Director of Events (Registration, Scheduler, Scorer, Gate Staff,
-- Facilities); everyone else, Director of Programs.
insert into director_areas (coach_id, org, area, granted_by, granted_at)
select l.coach_id, l.org, a.area, 'Staff roles cleanup', now()
  from leaving_admins l cross join (values ('players'), ('practices'), ('teams'), ('uniforms')) a(area)
 where not (l.coach_id = '3946171' and l.org = 'scenic-city')
on conflict do nothing;
insert into director_areas (coach_id, org, area, granted_by, granted_at)
select l.coach_id, l.org, a.area, 'Staff roles cleanup', now()
  from leaving_admins l cross join (values ('programs'), ('scheduling'), ('scores'), ('gate'), ('facilities')) a(area)
 where l.coach_id = '3946171' and l.org = 'scenic-city'
on conflict do nothing;

select set_role(l.coach_id, l.org, 'Director', true, 'Staff roles cleanup'),
       set_role(l.coach_id, l.org, 'Admin', false, 'Staff roles cleanup')
  from leaving_admins l;
