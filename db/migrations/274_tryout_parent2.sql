-- A 2nd parent on a tryout sign-up (Earl, Dec 21: each parent signs their own parent waivers; lib/waivers-due.ts asks
-- them at login). Optional: name and cell together, email optional. Additive: live-safe.
alter table tryout_signups add column if not exists parent2_name text check (parent2_name is null or length(parent2_name) <= 80);
alter table tryout_signups add column if not exists parent2_cell text check (parent2_cell is null or parent2_cell ~ '^[0-9]{10}$');
alter table tryout_signups add column if not exists parent2_email text check (parent2_email is null or length(parent2_email) <= 120);
create index if not exists tryout_signups_parent_cell on tryout_signups (parent_cell);
create index if not exists tryout_signups_parent2_cell on tryout_signups (parent2_cell);
-- The player's own typed name, on the waivers they agree to themselves (Player Expectations; Earl, Dec 21).
alter table tryout_waivers add column if not exists player_name text check (player_name is null or length(player_name) between 2 and 80);
