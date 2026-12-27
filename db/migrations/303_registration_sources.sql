-- Tracked registration links (Earl, Dec 27): /r/<event>/<source>, e.g. /r/2027-SC-March-Shootout/website, counts each
-- open per day and remembers the source on that phone for 30 days; a new team registered after it is tagged with it.
alter table scenic_registrations add column if not exists source text check (source ~ '^[a-z0-9-]{1,24}$');

create table if not exists registration_link_clicks (
  program_id bigint not null references scenic_programs(id) on delete cascade,
  source text not null check (source ~ '^[a-z0-9-]{1,24}$'),
  day date not null,
  n int not null default 0,
  primary key (program_id, source, day)
);
alter table registration_link_clicks enable row level security;
revoke all on registration_link_clicks from anon, authenticated;
