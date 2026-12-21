import type { SessionUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { familyPlayers, parentOf } from "@/lib/family-players";
import { publicTryouts } from "@/lib/public-facts";
import MyFamily from "./MyFamily";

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
  const players = await familyPlayers(db, org, parent.cell, open?.id ?? null);
  return (
    <MyFamily
      org={org}
      players={players}
      tryouts={open ? { id: open.id, name: open.name } : null}
    />
  );
}
