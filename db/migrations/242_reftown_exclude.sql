-- RefTown export (lib/reftown.ts): a court can be left out of RefTown (unchecked "In RefTown" in the export's preview or
-- the League's gear → Officials → RefTown names), with or without RefTown names of its own. Additive: live-safe.

alter table reftown_places alter column location drop not null;
alter table reftown_places alter column sub_location drop not null;
alter table reftown_places add column if not exists excluded boolean not null default false;
