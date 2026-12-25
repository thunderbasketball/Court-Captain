-- The tryout interest map (Earl, Dec 26, 2026; lib/tryout-map.ts): each home town's spot on the map, found once with
-- Google Places from "City, ST" and kept (no person's details; only the town). Additive.
create table if not exists town_points (
  town     text primary key check (town ~ '^[a-z][a-z .''-]{0,59}, [a-z]{2}$'), -- "signal mountain, tn"
  lat      double precision,  -- null: Google didn't find it
  lng      double precision,
  found_at timestamptz not null default now()
);
alter table town_points enable row level security;
revoke all on town_points from anon, authenticated;
