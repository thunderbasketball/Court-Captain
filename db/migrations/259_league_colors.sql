-- Each league's slot color on an officials group's Games to officiate board, picked by the group (Earl, Dec 6).
-- Null: the board picks one. Keys match lib/league-colors.ts.
alter table officiating_partnerships
  add column if not exists color text check (color in ('sky', 'violet', 'teal', 'fuchsia', 'indigo', 'cyan', 'blue', 'pink', 'slate', 'orange')),
  add column if not exists color_set_by text;
