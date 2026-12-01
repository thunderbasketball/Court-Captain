import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, devBypass } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { groupAvailability } from "@/lib/official-availability";
import { officialsBoard } from "@/lib/officiating-schedule";
import { GamesToOfficiate } from "@/app/officiating/GamesToOfficiate";
import PageOutline from "@/app/PageOutline";

const dayChip = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

// The Officials Scheduler View (an officials group's Admins and Directors of Officials; `officialsBoard` decides, on the
// server): the whole screen for one Game Day, officials down the left, every gym's games and open spots in the middle.
async function View({ params, searchParams }: PageProps<"/org/[slug]/officials-scheduler">) {
  const user = await currentUser();
  if (!user) redirect(devBypass ? "/dev-login" : "/login");
  const [{ slug }, q] = await Promise.all([params, searchParams]);
  const board = await officialsBoard({ pool: db, now: () => new Date() }, user, slug);
  if (!board) redirect(`/org/${slug}`);
  const day = board.days.find((d) => d.date === q.day) ?? board.days[0];
  const availability = day ? await groupAvailability(db, slug, [day.date]) : {};
  return (
    <div className="flex flex-col lg:h-dvh lg:overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-zinc-950/10 bg-white px-3 py-2 dark:border-white/10 dark:bg-zinc-900">
        <Link href={`/org/${slug}?open=games#games`} className="text-sm font-medium text-thunder-blue hover:underline dark:text-blue-400">
          ← Home
        </Link>
        <h1 className="text-base font-semibold">Officials Scheduler View</h1>
        {user.actingBy && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Viewing as {user.firstName}</span>}
        <nav aria-label="Game Day" className="flex gap-1 overflow-x-auto">
          {board.days.map((d) => (
            <Link
              key={d.date}
              href={`/org/${slug}/officials-scheduler?day=${d.date}`}
              aria-current={d.date === day?.date ? "page" : undefined}
              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ring-1 ${
                d.date === day?.date
                  ? "bg-scenic-navy text-white ring-scenic-navy dark:bg-white dark:text-scenic-navy"
                  : "text-zinc-600 ring-zinc-950/10 dark:text-zinc-300 dark:ring-white/15"
              }`}
            >
              {dayChip(d.date)}
              <span className={d.open ? "ml-1 text-red-500" : "ml-1 opacity-70"}>{d.open ? `${d.open} open` : "✓"}</span>
            </Link>
          ))}
        </nav>
      </header>
      {day ? (
        <GamesToOfficiate org={slug} board={board} scheduler={{ day: day.date, availability }} />
      ) : (
        <p className="p-4 text-sm text-zinc-500">No games to officiate yet.</p>
      )}
    </div>
  );
}

export default function Page(props: PageProps<"/org/[slug]/officials-scheduler">) {
  return (
    <Suspense fallback={<PageOutline />}>
      <View {...props} />
    </Suspense>
  );
}
