import { db } from "@/lib/db";
import { orgInfo } from "@/lib/org-registry";
import { heroFor } from "@/lib/public-org";
import { publicFacts, publicHelp } from "@/lib/public-facts";
import { ApplyToOfficiate } from "../../../officials/ApplyToOfficiate";
import FindMyPlayer from "../../../find-player/FindMyPlayer";
import SubCard from "../../../SubCard";
import OrgTeams from "../../../login/[org]/OrgTeams";
import OurGyms from "../../../login/[org]/OurGyms";
import PublicHelp from "../../../login/[org]/PublicHelp";
import PublicPrograms from "../../../login/[org]/PublicPrograms";
import { programCards } from "../../../login/[org]/program-cards";

// An organization's own public information on the new site (Earl, Dec 9: its public page should say more about it): the
// same facts and parts as its login page (lib/public-facts), no login and no people: the most inviting thing true today
// with its numbers, its own programs, its teams, Find my player's team, its gyms with their coming games, Apply to
// officiate and its help. The League (the page's middle) isn't repeated here.
export default async function OrgPublic({ org }: { org: string }) {
  const o = await orgInfo(db, org);
  if (!o) return null;
  const f = await publicFacts(org, new Date());
  const { today, players, teams, gyms, recruiting } = f;
  const { programs, leagues } = programCards(f);
  const hero = heroFor({
    org,
    today,
    own: f.own.map((p) => ({ ...p, register: f.teamSignup && p.registering })),
    seasons: f.seasons.map((p) => ({
      name: p.name,
      regCloses: p.reg_closes,
      startsOn: p.starts_on,
    })),
    tryouts: f.tryouts,
    leagues: f.leagues,
    teams: teams.length,
    counts: f.counts,
    gyms: gyms.length,
    hosting: f.hosting,
    players,
    recruiting: recruiting.length > 0,
    openable: [...programs, ...leagues].some((p) => p.openable),
  });
  const help = await publicHelp(org);
  return (
    <section className="space-y-4">
      <div className="px-1">
        {hero.line && (
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            {hero.line}
          </p>
        )}
        {/* 🏀 Tryouts: Register, while a Season takes tryout sign-ups (Earl, Dec 21). */}
        {f.tryouts.map((t) => (
          <a
            key={t.id}
            href={`/tryouts/${t.id}`}
            className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-amber-400 px-4 py-3 text-sm font-black text-zinc-950 shadow-sm hover:bg-amber-300"
          >
            <span>🏀 {t.name} Tryouts: Register</span>
            <span aria-hidden>→</span>
          </a>
        ))}
        {hero.stats.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {hero.stats.map((x) => (
              <span
                key={x.label}
                className="rounded-2xl bg-white px-3 py-2 text-center shadow-sm ring-1 ring-zinc-950/5 dark:bg-zinc-950 dark:ring-white/10"
              >
                <span className="block text-lg leading-none font-black tabular-nums">
                  {x.value}
                </span>
                <span className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">
                  {x.label}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>
      {programs.length > 0 && <PublicPrograms org={org} programs={programs} />}
      <OrgTeams org={org} teams={teams} today={today} />
      {players && (
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
            Parents
          </h2>
          <SubCard title="Find my player's team">
            <FindMyPlayer today={today} />
          </SubCard>
        </section>
      )}
      <OurGyms gyms={gyms} day={f.gymDay} />
      {recruiting.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">
            Officials
          </h2>
          {recruiting.map((r) => (
            <ApplyToOfficiate key={r.org} org={r.org} name={r.name} />
          ))}
        </section>
      )}
      {help.length > 0 && <PublicHelp articles={help} />}
    </section>
  );
}
