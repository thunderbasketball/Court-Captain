-- Weekly emails (lib/weekly-emails.ts): a Sent log (Earl, Dec 6). Each send keeps who it went to (name, team, email; a
-- test: whoever asked) and, if the email service refused it, why. Older sends: null (not recorded). Additive: live-safe.

alter table program_weekly_email_sends add column if not exists sent_to jsonb;
alter table program_weekly_email_sends add column if not exists error text;
