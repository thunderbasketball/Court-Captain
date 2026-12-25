-- CourtCredit credits from registration dollars (Earl, Dec 25, 2026; lib/team-events.ts).
-- Each Season level: dollars of player registration per credit (Local $30, Regional $25, National $20). With the Season's
-- "credits from registration dollars" on, a team's credits = its players' paid registration dollars (less refunds)
-- ÷ its level's rate ÷ 10. Until then, every team gets its level's credits (the default). Additive.
alter table program_fee_levels add column if not exists dollars_per_credit numeric(7,2) check (dollars_per_credit is null or dollars_per_credit > 0);
alter table player_programs add column if not exists credits_from_dollars boolean not null default false;

-- Thunder's Spring 2027: the defaults and rates Earl gave.
update program_fee_levels l
   set credits = v.credits, dollars_per_credit = v.rate
  from player_programs p, (values ('local', 12, 30), ('regional', 22, 25), ('national', 38, 20)) as v(name, credits, rate)
 where p.id = l.program_id and p.org = 'thunder' and p.name = 'Spring 2027' and lower(l.name) = v.name
   and l.credits is null and l.dollars_per_credit is null;
