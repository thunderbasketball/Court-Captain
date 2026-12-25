-- CourtUniforms step 3 (Earl, Dec 24, 2026): with "Needs a uniform? Yes" the parent asks for a number, and an alternate in
-- case it's taken on the team. Adds only: two columns. The live site ignores them until it gets the code.

alter table team_uniforms
  add column parent_number text check (parent_number ~ '^\d{1,2}$'),
  add column parent_alt    text check (parent_alt ~ '^\d{1,2}$');
