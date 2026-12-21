import { db } from "@/lib/db";
import { currentSeason, teamSeasons } from "@/lib/team-seasons";
import { easternDate } from "@/lib/time";
import SubCard from "../../../SubCard";
import { TeamsContent } from "./content";

// Thunder's Teams card by season (Earl, Dec 21): a card per Season (newest first; the current one open, holding its teams
// as before with + and 📣 on the Teams card's title line), so Winter's teams sit under Winter 26/27 and Spring's under
// Spring 2027. With no Seasons: every team, as before.
export default async function TeamSeasons({ searchParams }: { searchParams: PageProps<"/org/thunder/teams">["searchParams"] }) {
  const [seasons, current] = await Promise.all([teamSeasons(db, easternDate(new Date())), currentSeason(db)]);
  if (!seasons.length) return <TeamsContent searchParams={searchParams} embedded />;
  return (
    <div className="space-y-3">
      {seasons.map((s) => (
        <SubCard key={s.id} title={s.name} count={s.id === current ? `${s.teams} · current` : s.teams} open={s.id === current}>
          <TeamsContent searchParams={searchParams} embedded season={s.id} primary={s.id === current} />
        </SubCard>
      ))}
    </div>
  );
}
