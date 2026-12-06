-- Weekly emails (lib/weekly-emails.ts): ⚠️ Acknowledge a schedule change, to the coaches of teams whose games changed
-- (or a game was added) after they confirmed; Thursday and Friday at noon and midnight. Only widens the allowed kinds:
-- live-safe.

alter table program_weekly_emails drop constraint if exists program_weekly_emails_kind_check;
alter table program_weekly_emails add constraint program_weekly_emails_kind_check
  check (kind in ('rate-officials', 'confirm-schedule', 'schedule-change'));
