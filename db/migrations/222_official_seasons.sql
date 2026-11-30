-- Officials' badges (SPEC.md section 14, Officials): Inactive (already: inactive_by / inactive_at) and the seasons they
-- officiate (Spring, Fall, Winter), set by the group's staff or the official. They're on the list to assign for a game
-- only when not Inactive and that game's season is marked. Everyone starts Inactive (Earl, Nov 29, 2026): the ones on the
-- list now, and anyone added from here on.
alter table org_officials
  add column seasons text[] not null default '{}' check (seasons <@ array['Spring', 'Fall', 'Winter']),
  add column badges_by text,
  add column badges_at timestamptz;
update org_officials set inactive_by = 'Everyone starts Inactive', inactive_at = now() where inactive_at is null;
alter table org_officials alter column inactive_by set default 'New official', alter column inactive_at set default now();
