-- Coach check-in on Game Days (SPEC.md section 13): a Head or Assistant Coach taps Check in on their phone and gets a
-- 4-digit code for the day; the host's gate staff see the coaches in the order they arrived, each with their code, and
-- check the code on the coach's phone before tapping ✓ (and handing over an armband). Rules in lib/coach-checkin.ts.

-- Gate Staff: an organization's Director who checks coaches in at its gyms on Game Days.
alter table director_areas drop constraint director_areas_area_check;
alter table director_areas add constraint director_areas_area_check
  check (area in ('players', 'teams', 'facilities', 'programs', 'officials', 'scheduling',
                  'uniforms', 'practices', 'events', 'support', 'scores', 'gate'));

-- A coach arrived (tapped Check in): their code for that day.
create table coach_arrivals (
  coach_id      text not null references users(coach_id) on delete cascade,
  day           date not null,
  code          text not null check (code ~ '^[0-9]{4}$'),
  requested_at  timestamptz not null,
  primary key (coach_id, day)
);

-- A coach checked in for a League game by the gate: by whom and when.
create table coach_checkins (
  id             bigserial primary key,
  matchup_id     bigint not null references scenic_matchups(id) on delete cascade,
  team_id        bigint not null references scenic_teams(id) on delete cascade,
  coach_id       text not null references users(coach_id) on delete cascade,
  role           text not null check (role in ('HeadCoach', 'AsstCoach')),
  checked_in_at  timestamptz not null,
  checked_in_by  text not null,
  checked_by_id  text not null,
  unique (matchup_id, coach_id)
);
create index coach_checkins_coach on coach_checkins(coach_id);

alter table coach_arrivals enable row level security;
alter table coach_checkins enable row level security;
revoke all on coach_arrivals, coach_checkins from anon, authenticated;
revoke all on sequence coach_checkins_id_seq from anon, authenticated;
