-- Registration discounts (Earl, Dec 26, 2026): an organization that runs programs (Scenic City) sets its own discounts on
-- team registrations, on Home → Discounts. Step 1 is the settings only; checkout uses them in step 2.
-- Adds only: three tables. The live site ignores them until it gets the code.

-- Team-count tiers: a checkout with at least min_teams teams gets percent off every team in it (the highest tier reached).
create table registration_discount_tiers (
  id         bigserial primary key,
  org        text not null references organizations(slug) on update cascade on delete cascade,
  min_teams  int not null check (min_teams between 2 and 100),
  percent    int not null check (percent between 1 and 100),
  set_by     text not null,
  set_at     timestamptz not null default now(),
  unique (org, min_teams)
);

-- Discount Groups: a named percent off every registration, for the organizations put in the group.
create table discount_groups (
  id         bigserial primary key,
  org        text not null references organizations(slug) on update cascade on delete cascade,
  name       text not null check (length(name) between 1 and 60),
  percent    int not null check (percent between 1 and 100),
  set_by     text not null,
  set_at     timestamptz not null default now()
);
create unique index discount_groups_name on discount_groups (org, lower(name));

-- An organization is in at most one of an organization's groups.
create table discount_group_members (
  group_id    bigint not null references discount_groups(id) on delete cascade,
  org         text not null references organizations(slug) on update cascade on delete cascade, -- the group's owner
  member_org  text not null references organizations(slug) on update cascade on delete cascade,
  added_by    text not null,
  added_at    timestamptz not null default now(),
  primary key (group_id, member_org),
  unique (org, member_org)
);

alter table registration_discount_tiers enable row level security;
alter table discount_groups enable row level security;
alter table discount_group_members enable row level security;
revoke all on registration_discount_tiers from anon, authenticated;
revoke all on discount_groups from anon, authenticated;
revoke all on discount_group_members from anon, authenticated;
