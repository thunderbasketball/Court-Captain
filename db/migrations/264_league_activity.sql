-- League activity log (Earl, Dec 14; lib/league-activity.ts): every registration, date added or dropped, sit-out (and
-- its undo), take-out and withdrawal, recorded by the database itself so no way of making one is missed. Who did it: the
-- row's own "by" column, or for a delete the name the app sets for the transaction (set_config('app.by', …, true)).
-- emailed_at: when its email went to Earl (sent every 15 minutes by the weekly-emails job). Starts empty.
set local lock_timeout = '5s';
create table if not exists league_activity (
  id          bigserial primary key,
  program_id  bigint not null,
  team_id     bigint not null,
  team        text not null, -- its name then (a withdrawn team may be gone later)
  kind        text not null check (kind in ('registered', 'withdrew', 'taken_out', 'put_back', 'date_added', 'date_dropped', 'sit_out', 'sit_out_undone')),
  day         text, -- a Game Day (YYYY-MM-DD) or 'brackets'; null for the whole League
  by_name     text,
  at          timestamptz not null default now(),
  emailed_at  timestamptz
);
create index if not exists league_activity_program_at on league_activity (program_id, at desc);
create index if not exists league_activity_unsent on league_activity (at) where emailed_at is null;
alter table league_activity enable row level security;
revoke all on league_activity from anon, authenticated;
revoke all on sequence league_activity_id_seq from anon, authenticated;

-- The Sunday summary, once a week (its Sunday, Eastern): claimed before it's sent.
create table if not exists league_activity_digests (
  week     date primary key,
  sent_at  timestamptz not null default now(),
  error    text
);
alter table league_activity_digests enable row level security;
revoke all on league_activity_digests from anon, authenticated;

create or replace function league_activity_note(p bigint, t bigint, k text, d text, who text) returns void
language plpgsql as $$
begin
  insert into league_activity (program_id, team_id, team, kind, day, by_name)
  values (p, t, coalesce((select name from scenic_teams where id = t), 'Team ' || t), k, d,
          coalesce(who, nullif(current_setting('app.by', true), '')));
end $$;

create or replace function league_activity_reg() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from scenic_programs where id = coalesce(new.program_id, old.program_id) and kind = 'League') then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform league_activity_note(new.program_id, new.team_id, 'registered', null, new.registered_by);
  elsif tg_op = 'DELETE' then
    perform league_activity_note(old.program_id, old.team_id, 'withdrew', null, null);
  elsif new.removed_at is not null and old.removed_at is null then
    perform league_activity_note(new.program_id, new.team_id, 'taken_out', null, new.removed_by);
  elsif new.removed_at is null and old.removed_at is not null then
    perform league_activity_note(new.program_id, new.team_id, 'put_back', null, null);
  end if;
  return null;
end $$;

-- A date or sit-out deleted along with its registration (a withdrawal) isn't listed again: the withdrawal says it.
create or replace function league_activity_day() returns trigger
language plpgsql as $$
declare
  d text;
begin
  if not exists (select 1 from scenic_programs where id = coalesce(new.program_id, old.program_id) and kind = 'League') then
    return null;
  end if;
  if tg_op = 'DELETE' and not exists (select 1 from scenic_registrations where program_id = old.program_id and team_id = old.team_id) then
    return null;
  end if;
  if tg_table_name = 'scenic_registration_days' then
    d := (select g.day::text from game_days g where g.id = coalesce(new.game_day_id, old.game_day_id));
    if tg_op = 'INSERT' then
      perform league_activity_note(new.program_id, new.team_id, 'date_added', d, new.registered_by);
    else
      perform league_activity_note(old.program_id, old.team_id, 'date_dropped', d, null);
    end if;
  else
    if tg_op = 'INSERT' then
      perform league_activity_note(new.program_id, new.team_id, 'sit_out', new.off, new.set_by);
    else
      perform league_activity_note(old.program_id, old.team_id, 'sit_out_undone', old.off, null);
    end if;
  end if;
  return null;
end $$;

drop trigger if exists league_activity_reg on scenic_registrations;
create trigger league_activity_reg after insert or delete or update of removed_at on scenic_registrations
  for each row execute function league_activity_reg();
drop trigger if exists league_activity_days on scenic_registration_days;
create trigger league_activity_days after insert or delete on scenic_registration_days
  for each row execute function league_activity_day();
drop trigger if exists league_activity_off on scenic_team_off;
create trigger league_activity_off after insert or delete on scenic_team_off
  for each row execute function league_activity_day();
