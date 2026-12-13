-- Swap a team's opponent in a published schedule (Earl, Dec 13; lib/matchup-swap.ts): who swapped a game's teams, and when.
set local lock_timeout = '5s';
alter table scenic_matchups add column if not exists swapped_by text, add column if not exists swapped_at timestamptz;
