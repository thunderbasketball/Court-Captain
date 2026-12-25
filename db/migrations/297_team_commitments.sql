-- Team commitments on the tryout form (Earl, Dec 25, 2026; lib/tryout-signup.ts): each Season level's commitment, shown
-- on the tryout registration form, and the levels a family says their player is interested in (they pick all that
-- apply; placement is by what the player brings to a team). Additive.
alter table program_fee_levels add column if not exists commitment text check (commitment is null or char_length(commitment) <= 1000);
alter table tryout_signups add column if not exists interested_levels text[];

-- Thunder's Spring 2027: a first draft for Earl to change on the Season form.
update program_fee_levels l
   set commitment = v.words
  from player_programs p, (values
    ('local', 'Close to home: local one-day and weekend events in Chattanooga, TN and Dalton, GA. Little or no overnight travel.'),
    ('regional', 'Regional weekend tournaments a few hours away (Knoxville and Gatlinburg, TN; Atlanta, GA), plus local events. Some weekends need an overnight stay.'),
    ('national', 'National-level weekend tournaments across the Southeast and beyond (Alabama, Georgia, North Carolina, Ohio, Kentucky), mostly 3 days with overnight travel and hotel stays, plus regional and local events.')
  ) as v(name, words)
 where p.id = l.program_id and p.org = 'thunder' and p.name = 'Spring 2027' and lower(l.name) = v.name and l.commitment is null;
