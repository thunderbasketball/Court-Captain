-- Spring rosters, step 3 part 2 (Earl, Dec 22): a payment plan's monthly charges. Each later payment is charged to the
-- saved card on its due date; declined, it's tried again 3 days later, then 7 days after that (3 tries), with emails to
-- the parents and Thunder's Directors of Programs. Parents get a reminder 3 days before, may delay a payment once by up
-- to 7 days, and may pay the balance any time. Adds only: nothing the live site reads changes.
alter table player_payments add column if not exists tries smallint not null default 0 check (tries between 0 and 10);
alter table player_payments add column if not exists next_try_on date;          -- a declined charge's next automatic try
alter table player_payments add column if not exists last_error text check (last_error is null or length(last_error) <= 200);
alter table player_payments add column if not exists delayed_from date;         -- delayed once: its date before
alter table player_payments add column if not exists reminded_on date;          -- the 3-day reminder went out
-- What a Stripe form paid for: the 1st payment (or in full), a declined payment paid by the parent, or the whole balance.
alter table player_payments add column if not exists kind text check (kind is null or kind in ('first', 'due', 'balance'));
create index if not exists player_payments_retry on player_payments (next_try_on) where status = 'failed';
