-- Create teams for a Season (Earl, Dec 31): an organization's Spring team may share its Winter team's name
-- ("4B Hixson Smith" in both), as Thunder's do. Names are one per organization and Season (no Season: its own group).
-- In the League the newer one says its Season ("4B Hixson Smith (Spring)"), since League names are one per club.
drop index if exists org_teams_name;
create unique index if not exists org_teams_name on org_teams (org, coalesce(season_id, 0), lower(name));

-- The Season (Thunder's Seasons, used by every organization) a day falls in: from its start (none: always before) to
-- its end (none: the day before the next Season with a start; none: open-ended). The latest-starting one wins.
create or replace function season_at(d date) returns bigint language sql stable as $$
  select s.id from player_programs s
   where s.org = 'thunder' and s.kind = 'Season'
     and coalesce(s.starts_on, '-infinity'::date) <= d
     and d <= coalesce(s.ends_on,
           (select min(n.starts_on) - 1 from player_programs n
             where n.org = s.org and n.kind = 'Season' and n.starts_on > coalesce(s.starts_on, '-infinity'::date)),
           'infinity'::date)
   order by s.starts_on desc nulls last limit 1
$$;

-- A new team with no Season picked goes into today's (Eastern), wherever it's made (Add, import, an event's sign-up).
create or replace function org_teams_default_season() returns trigger language plpgsql as $$
begin
  if new.season_id is null and new.org <> 'thunder' then
    new.season_id := season_at((now() at time zone 'America/New_York')::date);
  end if;
  return new;
end $$;
drop trigger if exists org_teams_default_season on org_teams;
create trigger org_teams_default_season before insert on org_teams for each row execute function org_teams_default_season();
revoke all on function season_at(date) from anon, authenticated;
revoke all on function org_teams_default_season() from anon, authenticated;
