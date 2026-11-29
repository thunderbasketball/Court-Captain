-- A copy of a League's schedule each time a Game Day's REC or COMP is published (SPEC.md section 13): its games then
-- (teams, home and away, time, gym, court), who published it and when, so the Scheduler can see earlier versions and
-- what has changed since. `days`: the Game Day (the Brackets: all their days).
create table schedule_snapshots (
  id           bigserial primary key,
  program_id   bigint not null references scenic_programs(id) on delete cascade,
  day          date not null,
  days         date[] not null,
  level        text not null check (level in ('REC', 'COMP')),
  games        jsonb not null,
  published_by text not null,
  published_at timestamptz not null
);
create index schedule_snapshots_day on schedule_snapshots (program_id, day, published_at desc);
alter table schedule_snapshots enable row level security;
revoke all on schedule_snapshots from anon, authenticated;
