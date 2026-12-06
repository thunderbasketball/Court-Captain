-- Weekly emails (lib/weekly-emails.ts): 📝 Get Registered (Earl, Dec 6), on the days picked at a time picked, to the
-- coaches and organization staff of the League's teams (not ALL Season) not registered for the next Game Day, to
-- register by 9 PM Eastern the Sunday before it. weekdays: the days picked (0 Sunday; null: the email's own days).
-- Additive, and only widens the allowed kinds: live-safe.

alter table program_weekly_emails add column if not exists weekdays smallint[]
  check (weekdays is null or (cardinality(weekdays) between 1 and 7 and weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]));
alter table program_weekly_emails drop constraint if exists program_weekly_emails_kind_check;
alter table program_weekly_emails add constraint program_weekly_emails_kind_check
  check (kind in ('rate-officials', 'confirm-schedule', 'schedule-change', 'roster-incomplete', 'get-registered'));
