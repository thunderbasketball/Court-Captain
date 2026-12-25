import { db } from "@/lib/db";
import { tryoutSignups } from "@/lib/tryout-signup";
import SubCard from "../SubCard";
import TryoutShare from "./TryoutShare";
import TryoutMarketing from "./TryoutMarketing";
import WithdrawTryout from "../WithdrawTryout";
import { SOURCES, linkNotes, sourceCounts, tryoutFeed } from "@/lib/tryout-marketing";

const SITE = process.env.APP_URL?.startsWith("https://") ? process.env.APP_URL.replace(/\/$/, "") : "https://court-captain.com";

const COACH = { none: "", head: "Would Head Coach", assistant: "Would Assistant Coach" } as const;
const gradeName = (g: string) => (g === "K" ? "K" : `${g}${g === "1" ? "st" : g === "2" ? "nd" : g === "3" ? "rd" : "th"}`);
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const cell = (c: string) => `(${c.slice(0, 3)}) ${c.slice(3, 6)}-${c.slice(6)}`;

// A Season with Tryouts (its Directors of Programs): its public registration link to share, and who signed up, newest
// first (each opens to the parent's contact, school, birthdate, medical notes and coaching interest).
export default async function TryoutSignups({ programId, name }: { programId: string; name: string }) {
  const [list, counts, feed, notes] = await Promise.all([
    tryoutSignups(db, programId),
    sourceCounts(db, programId),
    tryoutFeed(db, programId, new Date(), SITE, null),
    linkNotes(db, programId),
  ]);
  const active = list.filter((s) => !s.withdrawn);
  const withdrawn = list.length - active.length;
  const coaches = active.filter((s) => s.coach !== "none").length;
  return (
    <SubCard title="📣 Tryout registration" count={`${active.length} signed up${coaches ? ` · ${coaches} would coach` : ""}${withdrawn ? ` · ${withdrawn} withdrawn` : ""}`}>
      <div className="space-y-3 text-sm">
        <p className="text-xs text-zinc-500">
          One free form for all of {name}&apos;s tryouts. Share it on social media: parents pick Boys or Girls and the grade, see their tryout time, and
          register. Each sign-up goes on that tryout&apos;s check-in list.
        </p>
        <TryoutShare path={`/tryouts/${programId}`} title={`${name} Tryouts`} />
        <TryoutMarketing programId={programId} sources={SOURCES} counts={counts} notes={notes} posts={feed?.posts ?? []} site={SITE} />
        {list.length > 0 && (
          <ul className="divide-y divide-zinc-100 rounded-lg ring-1 ring-zinc-950/10 dark:divide-white/5 dark:ring-white/10">
            {list.map((s) => (
              <li key={s.id} className={s.withdrawn ? "opacity-60" : undefined}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className={`font-medium ${s.withdrawn ? "line-through" : ""}`}>{s.name}</span>{" "}
                      <span className="text-xs text-zinc-500">
                        · {s.gender} {gradeName(s.grade)}
                        {s.tryout && ` · ${when(s.tryout)}`}
                      </span>
                      {s.withdrawn && <span className="ml-1 text-xs font-semibold text-red-700 dark:text-red-400">Withdrawn</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 text-xs">
                      {s.interested?.map((l) => (
                        <span key={l} className="rounded-full bg-zinc-100 px-2 py-0.5 font-semibold text-zinc-700 dark:bg-white/10 dark:text-zinc-200">
                          {l}
                        </span>
                      ))}
                      {s.medical && <span title="Medical notes">⚕️</span>}
                      {s.coach !== "none" && <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">Coach</span>}
                    </span>
                  </summary>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 px-3 pb-2 text-xs">
                    <dt className="text-zinc-500">Parent</dt>
                    <dd>
                      {s.parent}
                      {s.role && ` (${s.role})`} · <a className="text-thunder-blue" href={`tel:${s.cell}`}>{cell(s.cell)}</a> ·{" "}
                      <a className="text-thunder-blue" href={`mailto:${s.email}`}>{s.email}</a>
                    </dd>
                    {s.parent2 && (
                      <>
                        <dt className="text-zinc-500">2nd parent</dt>
                        <dd>
                          <a className="text-thunder-blue" href={`tel:${s.parent2}`}>{cell(s.parent2)}</a>
                        </dd>
                      </>
                    )}
                    {s.address && (
                      <>
                        <dt className="text-zinc-500">Address</dt>
                        <dd>{s.address}</dd>
                      </>
                    )}
                    <dt className="text-zinc-500">School</dt>
                    <dd>{s.school}</dd>
                    <dt className="text-zinc-500">Birthdate</dt>
                    <dd>{new Date(`${s.birthdate}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })}</dd>
                    {s.tryout && (
                      <>
                        <dt className="text-zinc-500">Tryout</dt>
                        <dd>
                          {when(s.tryout)}
                          {s.location && ` · ${s.location}`}
                        </dd>
                      </>
                    )}
                    {s.medical && (
                      <>
                        <dt className="text-zinc-500">Medical</dt>
                        <dd className="whitespace-pre-wrap">{s.medical}</dd>
                      </>
                    )}
                    {s.interested && (
                      <>
                        <dt className="text-zinc-500">Interested in</dt>
                        <dd className="font-semibold">{s.interested.length ? s.interested.join(", ") : "—"}</dd>
                      </>
                    )}
                    {s.coach !== "none" && (
                      <>
                        <dt className="text-zinc-500">Coaching</dt>
                        <dd className="font-semibold text-emerald-700 dark:text-emerald-400">{COACH[s.coach]}</dd>
                      </>
                    )}
                    <dt className="text-zinc-500">Signed up</dt>
                    <dd>{when(s.at)}</dd>
                    {s.withdrawn && (
                      <>
                        <dt className="text-zinc-500">Withdrawn</dt>
                        <dd className="font-semibold text-red-700 dark:text-red-400">
                          {when(s.withdrawn)}
                          {s.withdrawnBy && ` by ${s.withdrawnBy}`}
                        </dd>
                      </>
                    )}
                  </dl>
                  {!s.withdrawn && (
                    <div className="px-3 pb-2">
                      <WithdrawTryout first={s.name.split(" ")[0]} season={name} signupId={s.id} />
                    </div>
                  )}
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SubCard>
  );
}
