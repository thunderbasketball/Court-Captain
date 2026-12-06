-- Weekly emails (lib/weekly-emails.ts): a second one, 📅 Confirm your schedule, to the coaches of teams with games this
-- week they haven't confirmed. Only widens the allowed kinds: live-safe.

alter table program_weekly_emails drop constraint if exists program_weekly_emails_kind_check;
alter table program_weekly_emails add constraint program_weekly_emails_kind_check check (kind in ('rate-officials', 'confirm-schedule'));
