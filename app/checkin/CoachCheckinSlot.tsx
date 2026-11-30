import type { SessionUser } from "@/lib/auth/service";
import { myCheckin } from "@/lib/coach-checkin";
import { db } from "@/lib/db";
import CoachCheckin from "./CoachCheckin";

// Under the header on a day the person coaches a League game (Head or Assistant Coach): their Game Day check-in.
export default async function CoachCheckinSlot({ user }: { user: SessionUser }) {
  const mine = await myCheckin(db, user, new Date());
  if (!mine) return null;
  return (
    <div className="mx-auto max-w-3xl px-4 pt-3 lg:max-w-6xl">
      <CoachCheckin start={mine} viewOnly={!!user.actingBy} />
    </div>
  );
}
