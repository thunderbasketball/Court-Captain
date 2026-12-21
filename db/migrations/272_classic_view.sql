-- Classic view use (Earl, Dec 21; lib/classic-view.ts): everyone opens the new view; tapping "Classic view" opens the old
-- one for that visit. Each switch, page opened and card opened while in Classic is one row, so the new view can be
-- improved where people still go back. `what`: a page's address with its numbers masked (/org/thunder/teams/#), or a
-- card's title (at most 80 characters). View As and CourtCaptain staff aren't recorded.
set local lock_timeout = '5s';
create table if not exists classic_events (
  id       bigserial primary key,
  coach_id text not null,
  org      text,
  kind     text not null check (kind in ('switch', 'page', 'card', 'back')),
  what     text not null default '' check (length(what) <= 80),
  at       timestamptz not null default now()
);
create index if not exists classic_events_at on classic_events (at);
alter table classic_events enable row level security;
revoke all on classic_events from anon, authenticated;
