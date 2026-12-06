-- Weekly emails (lib/weekly-emails.ts): 📋 Roster not complete (Earl, Dec 6), every day at a time picked, to the coaches and
-- organization staff of teams with a game scheduled whose roster isn't complete. Only widens the allowed kinds: live-safe.

alter table program_weekly_emails drop constraint if exists program_weekly_emails_kind_check;
alter table program_weekly_emails add constraint program_weekly_emails_kind_check
  check (kind in ('rate-officials', 'confirm-schedule', 'schedule-change', 'roster-incomplete'));
