-- Ask to leave the team (Earl, Dec 25, 2026; lib/tryout-withdraw.ts): a parent whose Spring player is on a team (so can't
-- withdraw from tryouts) asks to leave it. The Directors of Programs and the team's Head Coaches get an email; the team's
-- Roster card shows the request while the player is on the team. Additive.
create table leave_requests (
  id            bigint generated always as identity primary key,
  team_id       bigint not null references teams(id) on delete cascade,
  registrant_id text   not null,
  reason        text   check (reason is null or length(reason) <= 300),
  asked_by      text   not null,
  asked_at      timestamptz not null
);
create unique index leave_requests_one on leave_requests (team_id, registrant_id);
alter table leave_requests enable row level security;
revoke all on leave_requests from anon, authenticated;
revoke all on sequence leave_requests_id_seq from anon, authenticated;
