"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { askToLeaveTeam, withdrawMyTryout } from "./family/actions";
import { withdrawTryoutSignup } from "./programs/actions";

// Withdraw from tryouts (Dec 25): a parent's player (programId + playerId) or, for a Director, a sign-up (signupId).
// Asks first; the server checks who may.
export default function WithdrawTryout({
  first,
  season,
  programId,
  playerId,
  signupId,
  team,
  offer,
}: {
  first: string;
  season?: string; // e.g. Spring 2027; else "these tryouts"
  programId?: string;
  playerId?: string;
  signupId?: string;
  team?: { id: string; name: string; asked: boolean } | null; // on a team: Ask to leave instead (parents)
  offer?: boolean; // an open team offer: decline it first (parents)
}) {
  if (!signupId && team) return <AskToLeave first={first} programId={programId ?? ""} playerId={playerId ?? ""} team={team} />;
  if (!signupId && offer)
    return <p className="text-xs text-zinc-600 dark:text-zinc-400">{first} has a team offer. To not play, tap Decline on the offer under 🏀 Team offers.</p>;
  return <Withdraw first={first} season={season} programId={programId} playerId={playerId} signupId={signupId} />;
}

function Withdraw({
  first,
  season,
  programId,
  playerId,
  signupId,
}: {
  first: string;
  season?: string;
  programId?: string;
  playerId?: string;
  signupId?: string;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const go = () =>
    start(async () => {
      setMsg(null);
      const r = signupId ? await withdrawTryoutSignup(signupId) : await withdrawMyTryout(programId ?? "", playerId ?? "");
      if (!r.ok) return setMsg(r.message);
      setAsking(false);
      router.refresh();
    });
  if (!asking)
    return (
      <button type="button" onClick={() => setAsking(true)} className="text-xs font-semibold text-red-700 hover:underline dark:text-red-400">
        Withdraw from tryouts
      </button>
    );
  return (
    <div className="mt-1 space-y-2 rounded-lg bg-red-50 p-2 text-sm ring-1 ring-red-600/20 dark:bg-red-500/10">
      <p>
        Withdraw {first} from {season ? `${season} tryouts` : "these tryouts"}? They come off the check-in lists. You can register them again while tryouts are open.
      </p>
      {msg && <p className="font-semibold text-red-700 dark:text-red-300">{msg}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={go} className="rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700">
          {busy ? "Withdrawing…" : "Yes, withdraw"}
        </button>
        <button type="button" onClick={() => setAsking(false)} className="rounded-full px-3 py-1 text-xs font-semibold text-zinc-600 ring-1 ring-zinc-300">
          Keep them registered
        </button>
      </div>
    </div>
  );
}

// Ask to leave the team (Dec 25): the player is on a team, so they can't withdraw; the Directors and Head Coach get it.
function AskToLeave({ first, programId, playerId, team }: { first: string; programId: string; playerId: string; team: { id: string; name: string; asked: boolean } }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (team.asked)
    return (
      <p className="text-xs text-zinc-600 dark:text-zinc-400">
        You asked for {first} to leave {team.name}. The Director will take them off and let you know.
      </p>
    );
  const go = () =>
    start(async () => {
      setMsg(null);
      const r = await askToLeaveTeam(programId, playerId, team.id, reason);
      if (!r.ok) return setMsg(r.message);
      setAsking(false);
      router.refresh();
    });
  if (!asking)
    return (
      <button type="button" onClick={() => setAsking(true)} className="text-xs font-semibold text-red-700 hover:underline dark:text-red-400">
        Ask to leave {team.name}
      </button>
    );
  return (
    <div className="mt-1 space-y-2 rounded-lg bg-red-50 p-2 text-sm ring-1 ring-red-600/20 dark:bg-red-500/10">
      <p>
        {first} is on {team.name}, so the Director takes them off. Ask to leave? The Director and Head Coach get your request.
      </p>
      <input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={300}
        placeholder="Reason (optional)"
        className="w-full rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm dark:border-zinc-600 dark:bg-zinc-900"
      />
      {msg && <p className="font-semibold text-red-700 dark:text-red-300">{msg}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={go} className="rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700">
          {busy ? "Sending…" : "Send request"}
        </button>
        <button type="button" onClick={() => setAsking(false)} className="rounded-full px-3 py-1 text-xs font-semibold text-zinc-600 ring-1 ring-zinc-300">
          Never mind
        </button>
      </div>
    </div>
  );
}
