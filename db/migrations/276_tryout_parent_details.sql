-- Tryout form, parent details (Earl, Dec 21): the parent's first and last name and role (Father, Mother, Step-Father,
-- Step-Mother, Guardian), the player's address, and when the parent's email was verified (their family account's).
-- The 2nd parent gives only a cell; they verify their email at their first login.
alter table tryout_signups add column if not exists parent_first text check (parent_first is null or length(parent_first) between 1 and 40);
alter table tryout_signups add column if not exists parent_last text check (parent_last is null or length(parent_last) between 1 and 40);
alter table tryout_signups add column if not exists parent_role text
  check (parent_role is null or parent_role in ('Father', 'Mother', 'Step-Father', 'Step-Mother', 'Guardian'));
alter table tryout_signups add column if not exists street text check (street is null or length(street) between 3 and 100);
alter table tryout_signups add column if not exists city text check (city is null or length(city) between 2 and 60);
alter table tryout_signups add column if not exists state text check (state is null or state ~ '^[A-Z]{2}$');
alter table tryout_signups add column if not exists zip text check (zip is null or zip ~ '^[0-9]{5}(-[0-9]{4})?$');
alter table tryout_signups add column if not exists email_verified_at timestamptz;
