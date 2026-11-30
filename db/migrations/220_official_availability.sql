-- Officials' availability (SPEC.md section 14, Officials): for each upcoming Game Day, the hours a referee can work for
-- an officials group: all day, or chosen hours (each the hour starting then, 9 = 9–10 AM … 20 = 8–9 PM). Set by the
-- official only; who and when kept. No row: not said yet.
create table official_availability (
  org          text not null references organizations(slug) on delete cascade,
  coach_id     text not null references users(coach_id) on delete cascade,
  game_day_id  bigint not null references game_days(id) on delete cascade,
  all_day      boolean not null default false,
  hours        smallint[] not null default '{}' check (hours <@ array[9,10,11,12,13,14,15,16,17,18,19,20]::smallint[]),
  set_at       timestamptz not null,
  primary key (org, coach_id, game_day_id)
);
alter table official_availability enable row level security;
revoke all on official_availability from anon, authenticated;
