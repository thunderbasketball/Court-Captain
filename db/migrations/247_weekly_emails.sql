-- Weekly emails (lib/weekly-emails.ts): a League's Directors of Events set up emails that go out on their own each week,
-- a day and time (Eastern) and the message, under the League's gear → Weekly Emails Setup. First: Rate the officiating
-- (Head Coaches whose teams haven't rated a played game, in Bcc). Who set it recorded; every send kept (a scheduled send
-- once per week: the unique index). Additive: live-safe.

create table if not exists program_weekly_emails (
  program_id bigint not null references scenic_programs(id) on delete cascade,
  kind       text not null check (kind in ('rate-officials')),
  enabled    boolean not null default false,
  weekday    smallint not null check (weekday between 0 and 6), -- 0 Sunday
  send_at    time not null,
  message    text check (char_length(message) <= 3000),           -- null: the example text
  set_by     text not null,
  set_by_id  text references users(coach_id) on update cascade on delete set null,
  set_at     timestamptz not null default now(),
  primary key (program_id, kind)
);
create table if not exists program_weekly_email_sends (
  id         bigint generated always as identity primary key,
  program_id bigint not null references scenic_programs(id) on delete cascade,
  kind       text not null,
  slot       timestamptz not null,       -- the week's day and time it was for (a test: when it was sent)
  test       boolean not null default false,
  recipients integer not null,
  sent_by    text not null,              -- "Scheduled" or who sent a test
  sent_at    timestamptz not null default now()
);
create unique index if not exists program_weekly_email_once on program_weekly_email_sends (program_id, kind, slot) where not test;
alter table program_weekly_emails enable row level security;
alter table program_weekly_email_sends enable row level security;
revoke all on program_weekly_emails, program_weekly_email_sends from anon, authenticated;
