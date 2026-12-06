-- Gym notes (lib/gym-notes.ts): an organization's Facilities managers (Owners, Admins, Directors of Facilities) post a
-- short note on one of its gyms, 1 or 2 bullet points, shown on every game at that gym until it expires ("Just today":
-- the end of that day, Eastern; or a date and time they pick). One note per gym; who posted it recorded. Additive: live-safe.

create table if not exists gym_notes (
  gym_id     bigint primary key references gyms(id) on delete cascade,
  bullets    text[] not null check (cardinality(bullets) between 1 and 2),
  expires_at timestamptz not null,
  set_by     text not null,
  set_at     timestamptz not null default now()
);
alter table gym_notes enable row level security;
revoke all on gym_notes from anon, authenticated;
