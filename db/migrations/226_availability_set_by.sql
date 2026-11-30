-- Who set an official's availability (the official, or their group's Admins and Officials Assigners for them).
alter table official_availability add column if not exists set_by text;
