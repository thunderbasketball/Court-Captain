-- Spring rosters, step 1 (Earl, Dec 22): each Season's players, for its roster board, rosters and evaluations. Winter's
-- are its TeamSnap registrations (no Season: the current one); Spring's its tryout sign-ups ("tryout-<id>", as on the
-- tryouts' check-in lists). A player's id is a Season's own, so "one team" (two with a Director's OK) is per Season.
-- Additive (a view): live-safe.
create or replace view season_players as
  select g.registrant_id, coalesce(g.program_id, (
           select p.id from player_programs p where p.org = 'thunder' and p.kind = 'Season'
              and (p.starts_on is null or p.starts_on <= current_date)
            order by coalesce(p.starts_on, p.reg_opens) desc, p.id desc limit 1)) as program_id,
         g.first_name, g.last_name, g.gender, g.grade, g.grade_sort, g.birthdate, g.coach_request,
         g.parent1_first, g.parent1_last, g.parent1_cell, g.parent1_email,
         g.parent2_first, g.parent2_last, g.parent2_cell, g.parent2_email,
         false as tryout
    from registrations g
  union all
  select 'tryout-' || s.id, s.program_id, s.first_name, s.last_name, s.gender, s.grade,
         case when s.grade = 'K' then 0 else s.grade::int end, s.birthdate, null::text,
         coalesce(s.parent_first, s.parent_name), s.parent_last, s.parent_cell, s.parent_email,
         s.parent2_name, null::text, s.parent2_cell, s.parent2_email,
         true
    from tryout_signups s join player_programs p on p.id = s.program_id and p.org = 'thunder';
revoke all on season_players from anon, authenticated;

-- A TeamSnap registration without a Season goes to the Season that has started (Winter 26/27), never one whose
-- registration has only opened (Spring 2027 opens Dec 31; its players come from its tryouts). Else the newest one.
create or replace function registrations_program() returns trigger language plpgsql as $$
begin
  if new.program_id is null then
    new.program_id := coalesce(
      (select id from player_programs where org = 'thunder' and kind = 'Season' and (starts_on is null or starts_on <= current_date)
        order by coalesce(starts_on, reg_opens) desc, id desc limit 1),
      (select id from player_programs where org = 'thunder' and reg_opens <= current_date
        order by reg_opens desc, id desc limit 1),
      (select id from player_programs where org = 'thunder' order by coalesce(starts_on, reg_opens) desc, id desc limit 1));
  end if;
  return new;
end $$;
revoke all on function registrations_program() from public, anon, authenticated;
