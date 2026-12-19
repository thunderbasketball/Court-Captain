import { Suspense } from "react";
import PageOutline from "../../PageOutline";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser, devBypass } from "@/lib/auth/server";
import { requireFeature } from "@/lib/features-server";
import { db } from "@/lib/db";
import { gradesText } from "@/lib/event-names";
import { getEvent } from "@/lib/events";
import AppHeader from "../../AppHeader";
import ChatLink from "../../ChatLink";
import { eventWhen } from "../format";
import CheckIn from "./CheckIn";
import EventTools from "./EventTools";
import { hasArea } from "@/lib/org-admin";

export default function EventPage({ params }: PageProps<"/events/[id]">) {
  return (
    <Suspense fallback={<PageOutline />}>
      <Event params={params} />
    </Suspense>
  );
}

async function Event({ params }: { params: PageProps<"/events/[id]">["params"] }) {
  const user = await currentUser();
  if (!user) redirect(devBypass ? "/dev-login" : "/login");
  await requireFeature("thunder", "events");
  const { id } = await params;
  const event = await getEvent({ pool: db, now: () => new Date() }, user, id);
  if (!event) notFound();

  return (
    <>
      <AppHeader user={user} tab="schedule" context={user.isDirector ? "director" : undefined} />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 lg:max-w-6xl">
        <Link href="/events" className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-white">
          ← Events
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{event.name}</h1>
          <ChatLink chatKey={`event-${event.id}`} label="Chat with this event's check-in people" size="md" />
        </div>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          {eventWhen(event.startsAt)}
          {event.location && ` · ${event.location}`}
        </p>
        <p className="mt-0.5 text-xs text-zinc-400">
          {event.genders.join(" & ")} · {gradesText(event.grades)} · Check-in:{" "}
          {event.staff.length ? event.staff.join(", ") : "Director only"}
        </p>
        {event.notes && <p className="mt-2 text-sm whitespace-pre-wrap">{event.notes}</p>}
        {hasArea(user, "practices") && <EventTools id={event.id} name={event.name} back={await backTo(event.id)} />}
        <CheckIn target={{ kind: "event", id: event.id }} players={event.players} />
      </main>
    </>
  );
}

// Where Delete goes: the Session's program on its organization's Home, open (else the Events list).
async function backTo(eventId: string): Promise<string> {
  const r = await db.query<{ org: string; id: string }>(
    "select p.org, p.id::text from events e join player_programs p on p.id = e.program_id where e.id = $1",
    [eventId],
  );
  const p = r.rows[0];
  return p ? `/org/${encodeURIComponent(p.org)}?open=programs&program=${p.id}#program-${p.id}` : "/events";
}
