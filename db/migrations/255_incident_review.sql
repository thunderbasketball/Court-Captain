-- Technicals and ejections, both sides (lib/game-incidents.ts; Earl, Dec 6): officials report them too, from their games.
-- Each one waits for the other side to confirm or reject it (a Scorer's, for the game's officials; an official's, for the
-- game's Scorers), asked in a pop-up. A rejected one goes to the League and the officials group's Schedulers to settle:
-- it stands, or it's removed (kept, marked removed: it counts for nothing). Who and when is kept at each step.
-- Ones noted before today count as confirmed. Additive: live-safe.

alter table game_incidents add column if not exists source text not null default 'scorer' check (source in ('scorer', 'official'));
alter table game_incidents add column if not exists officials_org text; -- an official's report: their officials group
alter table game_incidents add column if not exists review text check (review in ('confirmed', 'rejected')); -- null: waiting
alter table game_incidents add column if not exists review_note text check (char_length(review_note) <= 200);
alter table game_incidents add column if not exists reviewed_by text;
alter table game_incidents add column if not exists reviewed_by_id text references users(coach_id) on update cascade on delete set null;
alter table game_incidents add column if not exists reviewed_at timestamptz;
alter table game_incidents add column if not exists settled text check (settled in ('stands', 'removed')); -- a rejected one, by the League or officials
alter table game_incidents add column if not exists settled_by text;
alter table game_incidents add column if not exists settled_by_id text references users(coach_id) on update cascade on delete set null;
alter table game_incidents add column if not exists settled_at timestamptz;

update game_incidents set review = 'confirmed', reviewed_by = 'Noted before confirming began', reviewed_at = now() where review is null;

create index if not exists game_incidents_waiting on game_incidents (matchup_id) where review is null;
create index if not exists game_incidents_to_settle on game_incidents (matchup_id) where review = 'rejected' and settled is null;
