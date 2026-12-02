-- Centers (lib/centers.ts): an organization with several sites under it (City of Chattanooga's community centers). Its
-- teams belong to a Center; a Director of Centers (new area 'centers') adds Centers and puts teams in them. Turned on per
-- organization by the CourtCenters feature. Additive: live-safe.

alter table director_areas drop constraint director_areas_area_check;
alter table director_areas add constraint director_areas_area_check
  check (area in ('players', 'teams', 'facilities', 'programs', 'officials', 'scheduling',
                  'uniforms', 'practices', 'events', 'support', 'scores', 'gate', 'assign', 'centers'));

create table if not exists org_centers (
  id          bigserial primary key,
  org         text not null references organizations(slug) on update cascade on delete cascade,
  name        text not null check (length(trim(name)) between 2 and 60),
  created_by  text not null,
  created_at  timestamptz not null default now(),
  updated_by  text,
  updated_at  timestamptz
);
create unique index if not exists org_centers_name on org_centers (org, lower(name));
alter table org_centers enable row level security;
revoke all on org_centers from anon, authenticated;

-- A team's Center, and who put it there.
alter table org_teams add column if not exists center_id bigint references org_centers(id) on delete set null;
alter table org_teams add column if not exists center_by text;
alter table org_teams add column if not exists center_at timestamptz;
create index if not exists org_teams_center on org_teams (center_id);

-- City of Chattanooga: CourtCenters on, its community centers, and each team placed by its name (fixed on the Centers card).
insert into org_features (org, feature, source, turned_on_by)
select slug, 'court-centers', 'comp', 'setup' from organizations where slug = 'city-of-chattanooga'
on conflict do nothing;

insert into org_centers (org, name, created_by)
select o.slug, c.name, 'setup'
  from organizations o, (values
    ('Avondale Community Center'), ('Brainerd Community Center'), ('Chris L. Ramsey Community Center'),
    ('East Chattanooga Community Center'), ('East Lake Community Center'), ('Glenwood Community Center'),
    ('Hixson Community Center'), ('North Chattanooga Community Center'), ('Shepherd Community Center'),
    ('South Chattanooga Community Center'), ('Tyner Community Center'), ('Washington Hills Community Center')) c(name)
 where o.slug = 'city-of-chattanooga'
on conflict do nothing;

update org_teams t set center_id = c.id, center_by = 'Placed by name', center_at = now()
  from org_centers c,
       (values ('Avondale Community Center', '%avondale%'), ('Brainerd Community Center', '%brainerd%'),
               ('Chris L. Ramsey Community Center', '%ramsey%'), ('East Chattanooga Community Center', '%east chattanooga%'),
               ('East Lake Community Center', '%east lake%'), ('Glenwood Community Center', '%glenwood%'),
               ('Hixson Community Center', '%hixson%'), ('North Chattanooga Community Center', '%north chattanooga%'),
               ('Shepherd Community Center', '%shepherd%'), ('South Chattanooga Community Center', '%south chattanooga%'),
               ('Tyner Community Center', '%tyner%'), ('Washington Hills Community Center', '%w% hills%')) p(center, pattern)
 where t.org = 'city-of-chattanooga' and t.center_id is null and c.org = t.org and c.name = p.center
   and lower(t.name) like p.pattern;
