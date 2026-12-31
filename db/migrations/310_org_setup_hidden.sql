-- 📋 Get set up (Earl, Dec 31): an organization's first-steps checklist at the top of the new view. Its Owners, Admins and
-- Directors can hide it before every step is done; who hid it and when is kept.
create table if not exists org_setup_hidden (
  org text primary key references organizations (slug) on update cascade on delete cascade,
  hidden_by text not null,
  hidden_at timestamptz not null default now()
);
alter table org_setup_hidden enable row level security;
revoke all on org_setup_hidden from anon, authenticated;
