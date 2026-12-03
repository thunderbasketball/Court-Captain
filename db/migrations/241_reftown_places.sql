-- RefTown names (lib/reftown.ts): what RefTown calls each court a League plays on (Location, SubLocation), set on the
-- League's gear → Officials; the export uses them in place of the app's gym and court names. Keyed by the League's
-- organization and the Grid's court key. Additive: live-safe. Starts with Scenic City's names from its RefTown sheet.

create table if not exists reftown_places (
  org          text not null references organizations(slug) on delete cascade,
  court_key    text not null check (char_length(court_key) <= 40),
  location     text not null check (char_length(location) between 1 and 80),
  sub_location text not null check (char_length(sub_location) between 1 and 80),
  updated_by   text not null,
  updated_at   timestamptz not null default now(),
  primary key (org, court_key)
);
alter table reftown_places enable row level security;
revoke all on reftown_places from anon, authenticated;

insert into reftown_places (org, court_key, location, sub_location, updated_by)
select 'scenic-city', x.k, x.l, x.s, 'RefTown sheet'
  from (values ('o47-50', 'Christian Heritage MS', 'Main'),
               ('o48-51', 'East Hamilton HS', 'Main'),
               ('o48-52', 'East Hamilton HS', 'Aux'),
               ('o35-35', 'East Ridge CC', 'Main'),
               ('o43-46', 'Rossville MS', 'Main')) as x (k, l, s)
 where exists (select 1 from organizations where slug = 'scenic-city')
on conflict do nothing;
