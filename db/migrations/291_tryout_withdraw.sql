-- Tryout withdraw (Earl, Dec 25, 2026; lib/tryout-withdraw.ts): a parent (or a Director of Programs) withdraws a player
-- from a Season's tryouts. The sign-up is kept (evaluations stay), marked withdrawn with who and when; registering again
-- clears it. Additive: two columns, and season_players gains `withdrawn` (at the end) so rosters and offers skip them.
alter table tryout_signups add column withdrawn_at timestamptz, add column withdrawn_by text;
create or replace view season_players as
  select g.registrant_id, coalesce(g.program_id, (
           select p.id from player_programs p where p.org = 'thunder' and p.kind = 'Season'
              and (p.starts_on is null or p.starts_on <= current_date)
            order by coalesce(p.starts_on, p.reg_opens) desc, p.id desc limit 1)) as program_id,
         g.first_name, g.last_name, g.gender, g.grade, g.grade_sort, g.birthdate, g.coach_request,
         g.parent1_first, g.parent1_last, g.parent1_cell, g.parent1_email,
         g.parent2_first, g.parent2_last, g.parent2_cell, g.parent2_email,
         false as tryout, false as withdrawn
    from registrations g
  union all
  select 'tryout-' || s.id, s.program_id, s.first_name, s.last_name, s.gender, s.grade,
         case when s.grade = 'K' then 0 else s.grade::int end, s.birthdate, null::text,
         coalesce(s.parent_first, s.parent_name), s.parent_last, s.parent_cell, s.parent_email,
         s.parent2_name, null::text, s.parent2_cell, s.parent2_email,
         true, s.withdrawn_at is not null
    from tryout_signups s join player_programs p on p.id = s.program_id and p.org = 'thunder';
revoke all on season_players from anon, authenticated;
