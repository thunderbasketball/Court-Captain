-- A coach's check-in code lasts 60 seconds (lib/coach-checkin.ts): when the current one was made. `requested_at` stays
-- when they first tapped Check in that day (the gate's order of arrival).
alter table coach_arrivals add column if not exists code_at timestamptz;
update coach_arrivals set code_at = requested_at where code_at is null;
