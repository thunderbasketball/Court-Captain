-- Tryout dates at a gym (Earl, Dec 18; lib/facilities.ts): a gym's date can be for Tryouts, with its hours split into
-- slots of slot_minutes (30 to 240), which a Season's Tryouts card fills with gender + grade groups (several per slot).
alter table gym_availability drop constraint if exists gym_availability_use_check;
alter table gym_availability add constraint gym_availability_use_check check (use in ('practice', 'partner', 'in-house', 'tryouts'));
alter table gym_availability add column if not exists slot_minutes smallint check (slot_minutes between 30 and 240);
alter table gym_availability add constraint gym_availability_tryout_slots check ((use = 'tryouts') = (slot_minutes is not null));
