-- Officials' game notes (lib/official-notes.ts; Earl, Dec 6): a game's officials can leave notes on a League game they
-- worked (anything the League or the host should know), seen by the League's and the hosting organization's staff (Game
-- Day Report, Scores) and the officials. Who and when kept; the writer can take theirs off. Additive: live-safe.

create table if not exists game_official_notes (
  id            bigint generated always as identity primary key,
  matchup_id    bigint not null references scenic_matchups(id) on delete cascade,
  officials_org text references organizations(slug) on update cascade on delete set null,
  note          text not null check (char_length(note) between 1 and 500),
  noted_by      text not null,
  noted_by_id   text references users(coach_id) on update cascade on delete set null,
  noted_at      timestamptz not null default now()
);
create index if not exists game_official_notes_matchup on game_official_notes (matchup_id);
alter table game_official_notes enable row level security;
revoke all on game_official_notes from anon, authenticated;
