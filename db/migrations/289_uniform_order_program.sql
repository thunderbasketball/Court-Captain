-- Uniform orders by Program (Earl, Dec 24, 2026): each vendor order is for one Program (Season); which one is kept on the
-- order. Adds only: one column (older orders have none; they're shown by their players' teams). The live site ignores it.

alter table uniform_vendor_sends add column program_id bigint references player_programs(id) on delete set null;
