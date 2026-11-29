-- CourtCaptain's own page (SPEC.md section 14): app health and its To do list.
set local lock_timeout = '5s';

-- Slow spots: each slow query (SLOW_QUERY_MS, default 500 ms) counted per day by the start of its SQL (never values),
-- from lib/db.ts, so the Bottlenecks card shows where the app sticks. waited: times it first waited for a connection.
create table slow_spots (
  day      date not null,
  sql      text not null check (char_length(sql) <= 140),
  n        int not null default 0,
  total_ms bigint not null default 0,
  max_ms   int not null default 0,
  waited   int not null default 0,
  primary key (day, sql)
);
alter table slow_spots enable row level security;
revoke all on slow_spots from anon, authenticated;

-- CourtCaptain staff's To do list: in their order; who added and who finished each, and when.
create table platform_todos (
  id        bigint generated always as identity primary key,
  text      text not null check (char_length(text) between 1 and 300),
  note      text check (char_length(note) <= 1000),
  position  int not null,
  added_by  text not null,
  added_at  timestamptz not null default now(),
  done_by   text,
  done_at   timestamptz
);
create index platform_todos_order on platform_todos (position);
alter table platform_todos enable row level security;
revoke all on platform_todos from anon, authenticated;

-- What's waiting today (Earl's fix-later list and this week's open items), most pressing first.
insert into platform_todos (text, note, position, added_by) values
  ('Fix the gym name "Eart Ridge Community Center"', 'It shows that way on schedules and share pictures. Facilities → its gym → Edit.', 1, 'Earl Epps'),
  ('Turn on Google Drive for the app''s Google account and share the rules Doc', 'Optional: lets "Update the rules page from the Doc" work. Enable the Drive API for project thunderapp-513001; share the Doc with thunder-sheets@thunderapp-513001.iam.gserviceaccount.com as Viewer.', 2, 'Earl Epps'),
  ('Clean up the old court-org / court-solo feature rows', 'Due since the last pushes (re-copy any new ones to court-club first).', 3, 'Earl Epps'),
  ('Public page step 2: tagline, About, photos, links and a registration link', 'A Public page card in Organization settings, shown on the public page.', 4, 'Earl Epps'),
  ('Share a final on team pages', 'Share step 2: the same Share on Thunder, League and other organizations'' team pages.', 5, 'Earl Epps'),
  ('Needs a uniform: email the parent for the size', 'Ticking Needs a uniform emails the parent a link to enter the size, with payment instructions.', 6, 'Earl Epps'),
  ('Text volunteers for every CourtPlayers organization', 'Gate on CourtPlayers instead of Thunder; add "Would you help coach?" to the app''s player sign-up.', 7, 'Earl Epps'),
  ('Decide: Chat with coaches for every organization?', 'Chat only comes with CourtPlayers or CourtTeams today.', 8, 'Earl Epps'),
  ('Scheduler, brackets and Circuits: use the new program options', null, 9, 'Earl Epps'),
  ('Move the remaining pop-ups to cards; Facilities sub-pages as cards', 'Scheduler gears, Alternate name, Add/Import players, Add cell/email, Add a team, role pickers, Import gyms/teams.', 10, 'Earl Epps'),
  ('Drop the unused social_settings and social_posts tables', 'Left from the X auto-post that was removed.', 11, 'Earl Epps'),
  ('After Winter 26/27: remove the TeamSnap and FastBreak syncs', 'Once registrations and payments are in the app (SPEC section 14, To remove later).', 12, 'Earl Epps'),
  ('Speed up the test run', 'The full suite took 47 minutes on Nov 28 (the test database is slow). Drop leftover app_test_* schemas; look at running more files at once.', 13, 'Earl Epps');
