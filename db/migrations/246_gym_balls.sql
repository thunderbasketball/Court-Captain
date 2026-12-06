-- Basketballs at a gym (lib/gym-notes.ts): its organization's Facilities managers say whether the gym provides the game
-- basketballs or each team's coaches bring their own; shown on every game there with the gym's note. Who set it recorded.
-- Additive: live-safe.

alter table gyms add column if not exists balls text check (balls in ('gym', 'coaches'));
alter table gyms add column if not exists balls_by text;
alter table gyms add column if not exists balls_at timestamptz;
