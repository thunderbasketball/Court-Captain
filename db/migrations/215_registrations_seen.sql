-- When each person last looked at an organization's Registrations (SPEC.md section 14): My Roles shows a $ badge with
-- the registrations since then. One row per person and organization, replaced each time they look.
create table registrations_seen (
  coach_id text not null references users(coach_id) on delete cascade,
  org      text not null,
  seen_at  timestamptz not null,
  primary key (coach_id, org)
);
alter table registrations_seen enable row level security;
revoke all on registrations_seen from anon, authenticated;
