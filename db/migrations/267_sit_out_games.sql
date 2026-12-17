-- Sit-outs note the team's game that day (Earl, Dec 17; lib/league-activity.ts): the League activity email says which
-- game it was (opponent, time, gym) and what became of it. Kept when the sit-out is logged, before the game can come off.
set local lock_timeout = '5s';
alter table league_activity add column if not exists games jsonb;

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
      -- Its games that day as they were (the sit-out may take one off right after).
      update league_activity set games = (
        select jsonb_agg(jsonb_build_object(
                 'id', m.id::text, 'opponent', o.name, 'court', m.court_key, 'starts', to_char(m.starts, 'HH24:MI'),
                 'scored', m.score_a is not null or m.forfeit is not null) order by m.starts nulls last, m.id)
          from scenic_matchups m
          left join scenic_teams o on o.id = case when m.team_a = new.team_id then m.team_b else m.team_a end
         where m.program_id = new.program_id and m.day::text = new.off and (m.team_a = new.team_id or m.team_b = new.team_id))
       where id = currval('league_activity_id_seq');
    else
      perform league_activity_note(old.program_id, old.team_id, 'sit_out_undone', old.off, null);
    end if;
  end if;
  return null;
end $$;
