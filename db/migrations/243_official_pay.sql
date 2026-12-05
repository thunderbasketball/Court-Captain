-- Officials' pay (lib/official-pay.ts): a League's rate per game for each official Level, set on the League's gear →
-- Officials. The hosting site pays: each Game Day's Officials card (Home → Game Days) shows who works its gyms, their
-- games and what it owes each. Additive: live-safe.

create table if not exists league_official_pay (
  program_id bigint not null references scenic_programs(id) on delete cascade,
  level      text not null check (level in ('Certified', 'Experienced', 'Student')),
  cents      integer not null check (cents between 0 and 100000),
  set_by     text not null,
  set_at     timestamptz not null default now(),
  primary key (program_id, level)
);
alter table league_official_pay enable row level security;
revoke all on league_official_pay from anon, authenticated;
