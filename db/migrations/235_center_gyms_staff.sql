-- A Center's gym and Game Day staff (lib/centers.ts): the Director of Centers links each Center to its gym(s); its Center
-- Directors and the City's staff add its Scorer and Gate Staff, who score and check coaches in only for games at its gym.
-- Additive: live-safe.

alter table gyms add column if not exists center_id bigint references org_centers(id) on delete set null;
alter table gyms add column if not exists center_by text;
alter table gyms add column if not exists center_at timestamptz;
create index if not exists gyms_center on gyms (center_id);

create table if not exists org_center_staff (
  center_id   bigint not null references org_centers(id) on delete cascade,
  coach_id    text not null references users(coach_id) on update cascade on delete cascade,
  role        text not null check (role in ('scores', 'gate')),
  granted_by  text not null,
  granted_at  timestamptz not null default now(),
  primary key (center_id, coach_id, role)
);
create index if not exists org_center_staff_coach on org_center_staff (coach_id);
alter table org_center_staff enable row level security;
revoke all on org_center_staff from anon, authenticated;

-- Each gym named like a Center is that Center's gym (City of Chattanooga's three).
update gyms g set center_id = c.id, center_by = 'Linked by name', center_at = now()
  from org_centers c
 where c.org = g.org and g.center_id is null and lower(trim(c.name)) = lower(trim(g.name));
