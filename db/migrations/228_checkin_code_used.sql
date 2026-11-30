-- A coach's check-in code is used up once the gate confirms it (lib/coach-checkin.ts): when, so it's never shown or
-- accepted again; tapping Check in again (a game at another gym) gives a new one.
alter table coach_arrivals add column if not exists used_at timestamptz;
