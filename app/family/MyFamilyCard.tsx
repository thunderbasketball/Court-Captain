import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { familyPlayers, parentOf } from "@/lib/family-players";
import { publicTryouts } from "@/lib/public-facts";
import MyFamily from "./MyFamily";
import FamilyOffers from "./FamilyOffers";
import { familyOffers } from "@/lib/roster-offers";

// 👪 My family (Earl, Dec 21): the logged-in parent's players in an organization with CourtPlayers (theirs only, by their
// own cell), and the Season whose tryout registration is open, to register them.
export default async function MyFamilyCard({
  user,
  org,
}: {
  user: SessionUser;
  org: string;
}) {
  const parent = await parentOf(db, user);
  if (!parent) return null;
  const open = (await publicTryouts(org, new Date()))[0] ?? null;
  const [players, offers] = await Promise.all([
    familyPlayers(db, org, parent.cell, open?.id ?? null),
    // 🏀 Team offers for their players (Earl, Dec 22: Spring rosters; Thunder's teams).
    org === "thunder" ? familyOffers(db, user, new Date()) : Promise.resolve([]),
  ]);
  return (
    <div className="space-y-3">
      <FamilyOffers offers={offers} />
      <MyFamily
        org={org}
        players={players}
        tryouts={open ? { id: open.id, name: open.name } : null}
      />
    </div>
  );
}
