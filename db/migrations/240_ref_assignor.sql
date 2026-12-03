-- A League's referee assignor (lib/reftown.ts): the name on every game in the RefTown export. Set on the League's gear
-- → Officials. Additive: live-safe.

alter table scenic_programs add column if not exists ref_assignor text check (char_length(ref_assignor) <= 80);
alter table scenic_programs add column if not exists ref_assignor_by text;
alter table scenic_programs add column if not exists ref_assignor_at timestamptz;
