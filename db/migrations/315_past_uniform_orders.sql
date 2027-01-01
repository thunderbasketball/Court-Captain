-- Uniform orders brought in from a past Season's files (Spring 2026), before the app sent orders.
-- Their lines (uniform_vendor_sent) use a negative team_id (no team in the app) and the past
-- registration's id (past_registrations), or 'unregistered:...' for a child who never registered.
alter table uniform_vendor_sends add column if not exists past_season text
  check (past_season is null or length(past_season) between 1 and 40);
