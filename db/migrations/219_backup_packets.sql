-- Game Day backup packets emailed (SPEC.md section 13, Doomsday; lib/backup-packet.ts): when, how (the nightly job or
-- someone's Send now), the Game Days in it and who got it; or why none went (no Game Day this week, an error). The
-- CourtCaptain page shows the latest, so a missed night is seen.
create table backup_packets (
  id        bigint generated always as identity primary key,
  sent_at   timestamptz not null,
  how       text not null check (length(how) <= 100), -- 'nightly' or the name of who tapped Send now
  days      date[] not null default '{}',
  sent_to   text[] not null default '{}',
  problem   text check (length(problem) <= 500)
);
create index backup_packets_sent on backup_packets (sent_at desc);
alter table backup_packets enable row level security;
revoke all on backup_packets from anon, authenticated;
