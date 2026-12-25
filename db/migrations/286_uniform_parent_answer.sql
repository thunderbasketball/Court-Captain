-- CourtUniforms step 3 (Earl, Dec 24, 2026): a parent answers "Needs a uniform?" (Yes with a size, or No) for their player
-- on a team, in My family. Kept on the player's uniform row with who answered and when; their coach and the Director see it.
-- Adds only: four columns. The live site ignores them until it gets the code.

alter table team_uniforms
  add column parent_answer text check (parent_answer in ('yes', 'no')),
  add column parent_size   text,
  add column parent_by     text,
  add column parent_at     timestamptz;
