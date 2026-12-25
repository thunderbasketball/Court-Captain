import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { seesWho } from "@/lib/org-admin";
import type { OrgSlug } from "@/lib/orgs";
import { listTournaments, tournamentRole } from "@/lib/tournaments";
import TournamentList from "./TournamentList";

export const TOURNAMENT_ADD = "tournament-add";

// CourtCredit, step 1 (Earl, Dec 25): the organization's tournaments, grouped by weekend. Staff add (+ on the title row),
// change, approve and remove; coaches suggest one for approval. Who added it shows to Owners and Admins.
export default async function TournamentsCard({ org, user }: { org: OrgSlug; user: SessionUser }) {
  const [role, list, who] = await Promise.all([tournamentRole(db, user, org), listTournaments(db, user, org), seesWho(db, user, org)]);
  if (!role) return null;
  return <TournamentList org={org} role={role} list={list} seesWho={who} viewOnly={!!user.actingBy} addId={TOURNAMENT_ADD} />;
}
