-- Unused gyms on a Game Day (lib/unused-gyms.ts): a Scheduler switches a gym off the Grid for one date (it has no games
-- placed then), and on again from the Unused gyms list. Who did it, and when, is kept. Additive: live-safe.

create table if not exists scheduler_unused_gyms (
  day       date not null,
  gym_key   text not null, -- the Grid's gym key: 'p<id>' a partner's gym, 'o<id>' an organization's
  set_by    text not null,
  set_at    timestamptz not null default now(),
  primary key (day, gym_key)
);
alter table scheduler_unused_gyms enable row level security;
revoke all on scheduler_unused_gyms from anon, authenticated;
