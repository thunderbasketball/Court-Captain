-- CourtCredit, step 1 (Earl, Dec 25, 2026): each organization's list of tournaments for its teams' Spring schedules.
-- The organization's staff (Owners, Admins, Directors) add them; its coaches suggest one, and it waits for staff to approve.
-- Credits are the entry fee ÷ 100 ($300 = 3 credits), worked out in lib/tournaments.ts. Grades are set for Boys and Girls
-- separately: an event with Boys grades is open to Boys teams of those grades, with Girls grades to Girls teams.
-- Adds only: the feature for Thunder and one table. The live site ignores both until it gets the code.

insert into org_features (org, feature, source, turned_on_by)
values ('thunder', 'court-credit', 'setup', 'setup')
on conflict (org, feature) do nothing;

create table tournaments (
  id            bigserial primary key,
  org           text not null references organizations(slug) on update cascade on delete cascade,
  name          text not null check (length(name) between 2 and 120),
  starts_on     date not null,
  ends_on       date not null check (ends_on >= starts_on and ends_on <= starts_on + 14),
  location      text not null check (length(location) between 2 and 120),
  level         text not null check (level in ('Local', 'Regional', 'National')),
  boys_grades   text[] not null default '{}' check (boys_grades <@ array['K','1','2','3','4','5','6','7','8','9','10','11','12']),
  girls_grades  text[] not null default '{}' check (girls_grades <@ array['K','1','2','3','4','5','6','7','8','9','10','11','12']),
  fee_cents     int not null check (fee_cents between 0 and 10000000),
  link          text check (link is null or (length(link) <= 300 and link ~ '^https?://')),
  status        text not null default 'approved' check (status in ('approved', 'pending')),
  added_by      text not null,          -- the name, as shown
  added_by_id   text not null,          -- their coach_id (a coach sees and can take back their own suggestion)
  added_at      timestamptz not null default now(),
  approved_by   text,
  approved_at   timestamptz,
  check (cardinality(boys_grades) + cardinality(girls_grades) > 0)
);
create index tournaments_org on tournaments (org, starts_on);

alter table tournaments enable row level security;
revoke all on tournaments from anon, authenticated;
revoke all on sequence tournaments_id_seq from anon, authenticated;
