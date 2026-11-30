-- Which organization's gate checked a coach in (lib/coach-checkin.ts): a coach with an active code may be checked in at
-- any gate (arriving early to watch other games), for every game of theirs that day.
alter table coach_checkins add column if not exists gate_org text;
