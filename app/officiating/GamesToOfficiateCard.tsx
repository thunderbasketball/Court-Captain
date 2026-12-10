import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { officialsBoard } from "@/lib/officiating-schedule";
import { playedGames } from "@/lib/officials-worked";
import { GamesToOfficiate } from "./GamesToOfficiate";
import PlayedGames from "./PlayedGames";
import { groupAvailability } from "@/lib/official-availability";
import { incidentsToSettle } from "@/lib/game-incidents";
import { schedulesOfficials } from "@/lib/officials";
import SettleList from "../scores/SettleList";
import SubCard from "../SubCard";
import CrewSizes from "./CrewSizes";
import { crewSizes, tunesCrew } from "@/lib/official-crew";
import { mayExportReftown } from "@/lib/reftown";
import { isOrgSlug, type OrgSlug } from "@/lib/orgs";
import RefTownDays from "../RefTownDays";

// The Games to officiate card's inside: the board, built only while the card is open; then Played games (who actually
// officiated the last 14 days' games, to fix). On top, for its Schedulers: technicals and ejections rejected by the other
// side on its officials' games, to settle (lib/game-incidents).
export default async function GamesToOfficiateCard({ org, user }: { org: string; user: SessionUser }) {
  const deps = { pool: db, now: () => new Date() };
  const [board, played, toSettle, crew] = await Promise.all([
    officialsBoard(deps, user, org),
    playedGames(deps, user, org),
    schedulesOfficials(db, user, org).then((may) => (may ? incidentsToSettle(db, org) : [])),
    // Officials per game: the group's Admins and Directors of Officials (Earl, Dec 9).
    tunesCrew(db, user, org).then((may) => (may ? crewSizes(db, org, new Date()) : null)),
  ]);
  if (!board) return null;
  // ⬇ RefTown (Earl, Dec 9: on the officials group's page): each League it's approved to officiate, for its Directors of
  // Officials and Schedulers (lib/reftown checks again on every export and save).
  const partners = (
    await db.query<{ slug: string; name: string }>(
      `select o.slug, o.name from officiating_partnerships p join organizations o on o.slug = p.for_org
        where p.officials_org = $1 and p.status = 'approved'
          and exists (select 1 from scenic_programs s where s.org = p.for_org and s.kind = 'League')
        order by o.name`,
      [org],
    )
  ).rows;
  const ok = await Promise.all(partners.map((x) => mayExportReftown(db, user, x.slug)));
  const reftown = partners.filter((x, i) => ok[i] && isOrgSlug(x.slug));
  // What each official said they're available for, for the board's days (as the Scheduler View shows).
  const availability = await groupAvailability(db, org, board.days.map((d) => d.date));
  return (
    <>
      {toSettle.length > 0 && (
        <SubCard title="Technicals & ejections to settle" count={toSettle.length} alert open>
          <SettleList list={toSettle} canAct={!user.actingBy} />
        </SubCard>
      )}
      <GamesToOfficiate org={org} board={board} availability={availability} />
      {crew && (
        <SubCard title="Officials per game" count={crew.some((r) => r.officials !== r.standard) ? "tuned" : "standard"}>
          <CrewSizes officialsOrg={org} rows={crew} canEdit={!user.actingBy} />
        </SubCard>
      )}
      {reftown.map((x) => (
        <SubCard key={x.slug} title={reftown.length > 1 ? `⬇ RefTown · ${x.name}` : "⬇ RefTown"}>
          <RefTownDays org={x.slug as OrgSlug} user={user} now={new Date()} />
        </SubCard>
      ))}
      {played && <PlayedGames org={org} played={played} />}
    </>
  );
}
