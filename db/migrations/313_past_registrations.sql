-- Past Seasons' registrations (Jan 1, 2027; Earl: Spring 2026 and Fall 2026 as their own Seasons, from exported files).
-- History only, kept apart from `registrations` (Winter 26/27, which parent logins, rosters and fees read): shown on the
-- Registrations card, a card per Season, and used to tell a returning child already has the new-style uniform.
-- Loaded by `npm run import:past-season` (scripts/import-past-season.ts); a Season's rows are replaced together.
create table past_registrations (
  registrant_id    text primary key,           -- "<season>-<the export's Registrant Id>", e.g. spring-2026-12345
  org              text not null default 'thunder' references organizations(slug) on update cascade on delete cascade,
  season           text not null,              -- "Spring 2026"
  level            text,
  team             text,                       -- the team they were rostered on, e.g. "8B Butcher"
  first_name       text not null,
  last_name        text not null,
  gender           text check (gender in ('Boys', 'Girls')),
  birthdate        date,
  parent1_first    text, parent1_last text, parent1_cell text, parent1_email text,
  parent2_first    text, parent2_last text, parent2_cell text, parent2_email text,
  total_fees       numeric, amount_paid numeric, amount_remaining numeric,
  registered_at    text,
  imported_by      text not null,
  imported_at      timestamptz not null default now()
);
create index past_registrations_season on past_registrations (org, season);
create index past_registrations_person on past_registrations (lower(first_name), lower(last_name), birthdate);
alter table past_registrations enable row level security;
revoke all on past_registrations from anon, authenticated;
