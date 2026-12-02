-- Center Directors (lib/centers.ts): each Center's own Directors, who run only that Center's teams, coaches and rosters.
-- Chosen by the organization's Director of Centers (or an Owner) on the Centers card. Additive: live-safe.

create table if not exists org_center_directors (
  center_id   bigint not null references org_centers(id) on delete cascade,
  coach_id    text not null references users(coach_id) on update cascade on delete cascade,
  granted_by  text not null,
  granted_at  timestamptz not null default now(),
  primary key (center_id, coach_id)
);
create index if not exists org_center_directors_coach on org_center_directors (coach_id);
alter table org_center_directors enable row level security;
revoke all on org_center_directors from anon, authenticated;
