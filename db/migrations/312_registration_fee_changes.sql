-- Winter 26/27 fees, edited in the app (Jan 1, 2027: TeamSnap is retired; Earl: "update what fees are owed and mark
-- them as paid"). Each change is kept: who, when, what it was and what it became. The registration keeps the latest.
alter table registrations add column if not exists fees_changed_by text, add column if not exists fees_changed_at timestamptz;

create table registration_fee_changes (
  id            bigserial primary key,
  registrant_id text not null,
  total_before  numeric,
  paid_before   numeric,
  total_after   numeric not null check (total_after >= 0),
  paid_after    numeric not null check (paid_after >= 0),
  note          text check (note is null or length(note) <= 200),
  changed_by    text not null,
  changed_at    timestamptz not null default now()
);
create index registration_fee_changes_player on registration_fee_changes (registrant_id, changed_at desc);
alter table registration_fee_changes enable row level security;
revoke all on registration_fee_changes from anon, authenticated;
