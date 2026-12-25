-- Where each tracked tryout link was posted (Earl, Dec 25; lib/tryout-marketing.ts): notes on 📈 Marketing links and posts,
-- e.g. /facebook "Chattanooga Hoops Parents group", with who and when. A note on a new word adds that link to the list. Additive.
create table tryout_link_notes (
  id         bigint generated always as identity primary key,
  program_id bigint not null references player_programs(id) on delete cascade,
  source     text   not null check (source ~ '^[a-z0-9-]{1,24}$'),
  note       text   not null check (length(note) between 1 and 200),
  added_by   text   not null,
  added_at   timestamptz not null
);
create index tryout_link_notes_program on tryout_link_notes (program_id, source);
alter table tryout_link_notes enable row level security;
revoke all on tryout_link_notes from anon, authenticated;
revoke all on sequence tryout_link_notes_id_seq from anon, authenticated;
