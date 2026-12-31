-- RefTown removed (Earl, Dec 31): Scenic City no longer uses it. Its court names (241, 242) and each League's referee
-- assignor (240) go with the export; nothing else reads them.
drop table if exists reftown_places;
alter table scenic_programs drop column if exists ref_assignor;
alter table scenic_programs drop column if exists ref_assignor_by;
alter table scenic_programs drop column if exists ref_assignor_at;
