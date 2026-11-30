-- Versions are Version.Major.Minor.Fix (1.7.10.2) from Nov 29, 2026; the old two-part numbers (1.24) stay allowed, as some
-- people's last-seen version is still saved that way (lib/whats-new.ts OLD_NUMBERS reads them).
alter table whats_new_seen drop constraint if exists whats_new_seen_version_check;
alter table whats_new_seen add constraint whats_new_seen_version_check
  check (version ~ '^[0-9]{1,4}\.[0-9]{1,4}$' or version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$');
