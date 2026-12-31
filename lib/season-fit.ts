// Whether a Thunder team's Season is on at a League event's start (Earl, Dec 26: a March Shootout is for Spring teams,
// not Winter's). A Season runs from its start (none: always before) to its end (none: the day before the next Season
// with a start; none: open-ended). A team without a Season fits any event. Other organizations' teams (org_teams) use
// the same Seasons (Earl, Dec 31), in season_id: `col`.
export const TEAM_FITS = (t: string, eventStart: string, col = "program_id") => `(${t}.${col} is null or exists (
  select 1 from player_programs s where s.id = ${t}.${col}
     and coalesce(s.starts_on, '-infinity'::date) <= ${eventStart}
     and ${eventStart} <= coalesce(s.ends_on,
           (select min(n.starts_on) - 1 from player_programs n
             where n.org = s.org and n.kind = 'Season' and n.starts_on > coalesce(s.starts_on, '-infinity'::date)),
           'infinity'::date)))`;

// The Season (Thunder's Seasons, which every organization uses) a League event's start falls in: its name, or null.
export const SEASON_AT = (eventStart: string) => `(select s.name from player_programs s
   where s.org = 'thunder' and s.kind = 'Season'
     and coalesce(s.starts_on, '-infinity'::date) <= ${eventStart}
     and ${eventStart} <= coalesce(s.ends_on,
           (select min(n.starts_on) - 1 from player_programs n
             where n.org = s.org and n.kind = 'Season' and n.starts_on > coalesce(s.starts_on, '-infinity'::date)),
           'infinity'::date)
   order by s.starts_on desc nulls last limit 1)`;

// The same, as the Season's id (text), for a date: a new team's Season when none is picked (today's).
export const SEASON_ID_AT = (date: string) => `(select s.id::text from player_programs s
   where s.org = 'thunder' and s.kind = 'Season'
     and coalesce(s.starts_on, '-infinity'::date) <= ${date}
     and ${date} <= coalesce(s.ends_on,
           (select min(n.starts_on) - 1 from player_programs n
             where n.org = s.org and n.kind = 'Season' and n.starts_on > coalesce(s.starts_on, '-infinity'::date)),
           'infinity'::date)
   order by s.starts_on desc nulls last limit 1)`;
