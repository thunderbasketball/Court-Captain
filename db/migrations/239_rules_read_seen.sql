-- League rules read (lib/rules-read.ts): keep the rules each person confirmed, so a change to the rules asks them again
-- with what changed highlighted. Those who confirmed before this read the rules as they are now. Additive: live-safe.

alter table league_rules_read add column if not exists seen_md text;
update league_rules_read x set seen_md = p.rules_md from scenic_programs p where p.id = x.program_id and x.seen_md is null;
