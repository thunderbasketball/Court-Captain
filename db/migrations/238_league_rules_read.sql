-- Team staff confirm they've read a League's rules (lib/rules-read.ts): once per person per League, after scrolling
-- through the rules in a pop-up and checking "I have read the rules". When, kept. Additive: live-safe.

create table if not exists league_rules_read (
  program_id  bigint not null references scenic_programs(id) on delete cascade,
  coach_id    text not null references users(coach_id) on update cascade on delete cascade,
  read_at     timestamptz not null default now(),
  primary key (program_id, coach_id)
);
create index if not exists league_rules_read_coach on league_rules_read (coach_id);
alter table league_rules_read enable row level security;
revoke all on league_rules_read from anon, authenticated;
