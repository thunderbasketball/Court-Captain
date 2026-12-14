-- League activity before Dec 14 (Earl, Dec 14: the Scheduler's 📋 Entries & sit-outs): what's still in place is copied in
-- from the registrations, dates, sit-outs and take-outs themselves, with who and when. Undone sit-outs, dropped dates and
-- withdrawals from before then left no record. Marked emailed, so none of it is emailed. Only rows older than the log's
-- first one (nothing is listed twice).
set local lock_timeout = '5s';
with first as (select coalesce(min(at), now()) as t from league_activity),
old as (
  select r.program_id, r.team_id, 'registered' as kind, null::text as day, r.registered_by as by_name, r.registered_at as at
    from scenic_registrations r join scenic_programs p on p.id = r.program_id and p.kind = 'League'
  union all
  select r.program_id, r.team_id, 'taken_out', null, r.removed_by, r.removed_at
    from scenic_registrations r join scenic_programs p on p.id = r.program_id and p.kind = 'League' where r.removed_at is not null
  union all
  select d.program_id, d.team_id, 'date_added', g.day::text, d.registered_by, d.registered_at
    from scenic_registration_days d join game_days g on g.id = d.game_day_id join scenic_programs p on p.id = d.program_id and p.kind = 'League'
  union all
  select o.program_id, o.team_id, 'sit_out', o.off, o.set_by, o.set_at
    from scenic_team_off o join scenic_programs p on p.id = o.program_id and p.kind = 'League'
)
insert into league_activity (program_id, team_id, team, kind, day, by_name, at, emailed_at)
select o.program_id, o.team_id, coalesce(t.name, 'Team ' || o.team_id), o.kind, o.day, o.by_name, o.at, o.at
  from old o left join scenic_teams t on t.id = o.team_id, first
 where o.at < first.t;
