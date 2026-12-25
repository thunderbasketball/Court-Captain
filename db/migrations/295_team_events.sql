-- CourtCredit, step 2 (Earl, Dec 25, 2026): Spring Events. Each Season level's tournament credits (Local, Regional,
-- National), a team's own number when a Director changes it, the events a team selected, and each player's availability.
-- Adds only: two columns on each of two tables, and two tables. The live site ignores them until it gets the code.

alter table program_fee_levels add column credits numeric(7, 2) check (credits is null or credits between 0 and 10000);
alter table teams add column credits numeric(7, 2) check (credits is null or credits between 0 and 10000),
                  add column credits_by text, add column credits_at timestamptz;

-- A team's selected events: picked by its Head Coach (or a Director); Registered once a Director has entered the team.
create table team_events (
  team_id        bigint not null references teams(id) on delete cascade,
  tournament_id  bigint not null references tournaments(id) on delete cascade,
  selected_by    text not null,
  selected_by_id text not null,
  selected_at    timestamptz not null default now(),
  registered_by  text,
  registered_at  timestamptz,
  primary key (team_id, tournament_id)
);
create index team_events_tournament on team_events (tournament_id);

-- Each player's answer for a selected event: a parent's (in My family), or the coach's for them.
create table team_event_availability (
  team_id        bigint not null,
  tournament_id  bigint not null,
  registrant_id  text not null,
  can_go         boolean not null,
  answered_by    text not null,
  answered_at    timestamptz not null default now(),
  primary key (team_id, tournament_id, registrant_id),
  foreign key (team_id, tournament_id) references team_events (team_id, tournament_id) on delete cascade
);

alter table team_events enable row level security;
revoke all on team_events from anon, authenticated;
alter table team_event_availability enable row level security;
revoke all on team_event_availability from anon, authenticated;
