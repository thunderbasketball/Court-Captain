-- An official who confirmed a game can't cancel it (Earl, Dec 31): they ask the Assigner to put someone else on it. The
-- request is kept on their spot (when, and an optional reason) until the Assigner replaces them, which removes the spot.
alter table game_officials add column if not exists replace_asked_at timestamptz;
alter table game_officials add column if not exists replace_note text;
