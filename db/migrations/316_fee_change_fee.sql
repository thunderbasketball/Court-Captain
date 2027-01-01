-- Winter fees (Jan 1, 2027; Earl: "We built the add payment, add discount. We need to add an add fee"): a fee adds to
-- the player's total, so it's owed (e.g. a tournament or late fee). Kept like the others in registration_fee_changes,
-- with what it was for. Additive (one more allowed kind): live-safe, and it never waits long on a lock.
set local lock_timeout = '5s';
alter table registration_fee_changes drop constraint if exists registration_fee_changes_kind_check;
alter table registration_fee_changes add constraint registration_fee_changes_kind_check
  check (kind in ('payment', 'discount', 'fee', 'set'));
