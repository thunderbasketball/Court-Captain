-- Tryout registration (Earl, Dec 18; lib/tryout-signup.ts): a Season's public, shareable form. Free: a sign-up puts
-- the player on that tryout's check-in list (event_attendees, registrant_id 'tryout-<id>').
create table tryout_signups (
  id             bigint generated always as identity primary key,
  program_id     bigint not null references player_programs(id) on delete cascade,
  event_id       bigint references events(id) on delete set null, -- the tryout picked (null: it was deleted)
  first_name     text not null check (length(first_name) between 1 and 40),
  last_name      text not null check (length(last_name) between 1 and 40),
  gender         text not null check (gender in ('Boys', 'Girls')),
  grade          text not null check (grade in ('K', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12')),
  birthdate      date not null,
  school         text not null check (length(school) between 1 and 80),
  parent_name    text not null check (length(parent_name) between 1 and 80),
  parent_cell    text not null check (parent_cell ~ '^[0-9]{10}$'),
  parent_email   text not null check (length(parent_email) between 3 and 120),
  medical        text check (length(medical) <= 400),
  coach_interest text not null default 'none' check (coach_interest in ('none', 'head', 'assistant')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz
);
-- The same player signing up again changes their sign-up (not a second one).
create unique index tryout_signups_player on tryout_signups (program_id, lower(first_name), lower(last_name), birthdate);
create index tryout_signups_event on tryout_signups (event_id);
create index tryout_signups_cell on tryout_signups (parent_cell, created_at);
alter table tryout_signups enable row level security;
revoke all on tryout_signups from anon, authenticated;
