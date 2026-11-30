-- A team's League registration moved from one Game Day to a later one (SPEC.md section 13, Transfers): who, when, the
-- games each day and what each cost. When the new day costs more and the registration was paid, the difference is owed:
-- an invoice (T + id) emailed to the team's coaches, marked paid by the League's Owners.
create table registration_transfers (
  id           bigint generated always as identity primary key,
  program_id   bigint not null references scenic_programs(id) on delete cascade,
  team_id      bigint not null,
  from_day     date not null,
  to_day       date not null,
  from_games   smallint not null check (from_games in (1, 2)),
  to_games     smallint not null check (to_games in (1, 2)),
  from_cents   integer not null check (from_cents >= 0),
  to_cents     integer not null check (to_cents >= 0),
  owed_cents   integer not null default 0 check (owed_cents >= 0),
  why          text check (length(why) <= 300),
  moved_by     text not null,
  moved_at     timestamptz not null,
  emailed_to   text[] not null default '{}',
  paid_by      text,
  paid_at      timestamptz,
  foreign key (program_id, team_id) references scenic_registrations (program_id, team_id) on delete cascade
);
create index registration_transfers_team on registration_transfers (program_id, team_id);
alter table registration_transfers enable row level security;
revoke all on registration_transfers from anon, authenticated;
