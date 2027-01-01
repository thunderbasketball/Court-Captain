-- Winter fees (Jan 1, 2027; Earl: "an apply payment or apply discount, and then it logs which was applied and by
-- who"): each change says what it was. A payment adds to what's paid; a discount takes off the total.
alter table registration_fee_changes add column if not exists kind text not null default 'set'
  check (kind in ('payment', 'discount', 'set'));
alter table registration_fee_changes add column if not exists amount numeric check (amount is null or amount > 0);
