-- Tryout marketing (Earl, Dec 24, 2026; lib/tryout-marketing.ts): tracked links /t/<season>/<source> (e.g. grok, facebook,
-- flyer). Each open is counted per day; a new sign-up made after opening one is tagged with its source. Additive.
alter table tryout_signups add column source text check (source ~ '^[a-z0-9-]{1,24}$');
create table tryout_link_clicks (
  program_id bigint not null references player_programs(id) on delete cascade,
  source     text   not null check (source ~ '^[a-z0-9-]{1,24}$'),
  day        date   not null,
  n          int    not null default 0,
  primary key (program_id, source, day)
);
alter table tryout_link_clicks enable row level security;
revoke all on tryout_link_clicks from anon, authenticated;
