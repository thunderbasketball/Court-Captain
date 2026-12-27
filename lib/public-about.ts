// What an organization's public page shows about it (Public page step 2; Earl, Dec 27): its tagline, About and
// links (Organization settings → Public page), and a line for each registration open now: a Season's tryouts
// (CourtPlayers) and the League's team registration events. Their links are tracked as "public".
import type { Queryable } from "./sql";
import { hasFeature } from "./features";
import type { OrgSlug } from "./orgs";
import { eventSlug } from "./event-link";
import { getPublicProfile, LINK_KINDS, LINK_LABELS, type LinkKind } from "./public-profile";
import { listPhotos } from "./public-photos";
import { openPrograms } from "./team-signup";
import { easternDate } from "./time";

export type PublicAbout = {
  tagline: string;
  about: string;
  links: { kind: LinkKind; label: string; href: string }[];
  register: { label: string; detail: string; href: string }[];
  photos: string[]; // their links, in order (step 3)
};

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export async function publicAbout(q: Pick<Queryable, "query">, org: string, now: Date): Promise<PublicAbout | null> {
  const [p, teamsOpen, tryouts, photos] = await Promise.all([
    getPublicProfile(q, org),
    hasFeature(q, org as OrgSlug, "team-registration").then((on) => (on ? openPrograms(q, now) : [])),
    q.query<{ id: string; name: string; closes: string | null }>(
      `select distinct on (p.id) p.id::text, p.name, e.signup_closes::text as closes
         from player_programs p join events e on e.program_id = p.id and e.kind = 'Tryouts'
        where p.org = $1 and p.kind = 'Season' and p.tryouts and e.starts_at > $2
          and (e.signup_opens is null or e.signup_opens <= $3::date) and (e.signup_closes is null or e.signup_closes >= $3::date)
        order by p.id, e.starts_at`,
      [org, now, easternDate(now)],
    ),
    listPhotos(q, org),
  ]);
  const links = LINK_KINDS.filter((k) => p.links[k]).map((k) => ({
    kind: k,
    label: LINK_LABELS[k],
    href: k === "email" ? `mailto:${p.links[k]}` : p.links[k]!,
  }));
  const register = [
    ...tryouts.rows.map((t) => ({
      label: `${t.name} tryouts: register a player`,
      detail: "Free sign-up",
      href: `/t/${t.id}/public`,
    })),
    ...teamsOpen.map((e) => ({
      label: `${e.name}: register a team`,
      detail: `${day(e.startsOn)}${e.endsOn && e.endsOn !== e.startsOn ? `–${day(e.endsOn)}` : ""} · register by ${day(e.regCloses)}`,
      href: `/r/${eventSlug(e.name, e.startsOn) || e.id}/public`,
    })),
  ];
  if (!p.tagline && !p.about && !links.length && !register.length && !photos.length) return null;
  return { tagline: p.tagline, about: p.about, links, register, photos: photos.map((x) => x.src) };
}
