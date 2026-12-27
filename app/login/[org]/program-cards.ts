import { shortDate } from "@/lib/program-options";
import type { publicFacts } from "@/lib/public-facts";
import type { ProgramCard } from "./PublicPrograms";

// An organization's program cards for its public page (its login page, and the new site's public view; Earl, Dec 9):
// its own programs (Leagues and the like, then player seasons), and the Leagues (another organization's) its teams are
// in or its gyms host.
export function programCards(f: Awaited<ReturnType<typeof publicFacts>>): {
  programs: ProgramCard[];
  leagues: ProgramCard[];
} {
  const { today } = f;
  const status = (
    regCloses: string | null,
    startsOn: string | null,
    endsOn: string | null,
  ) =>
    regCloses && regCloses >= today
      ? `Register by ${shortDate(regCloses)}`
      : startsOn && startsOn > today
        ? `Starts ${shortDate(startsOn)}`
        : endsOn && endsOn >= today
          ? `Under way · ends ${shortDate(endsOn)}`
          : endsOn
            ? `Ended ${shortDate(endsOn)}`
            : "Under way";
  const seasons: ProgramCard[] = f.seasons.map((p) => ({
    id: `p${p.id}`,
    name: p.name,
    kind: p.kind,
    dates:
      p.starts_on && p.ends_on
        ? `${shortDate(p.starts_on)} – ${shortDate(p.ends_on)}`
        : "",
    status: status(p.reg_closes, p.starts_on, p.ends_on),
    logo: null,
    recLimited: false,
    register: false,
    openable: false,
  }));
  const programs: ProgramCard[] = f.own.map((p) => ({
    id: p.id,
    name: p.name,
    kind: p.kind,
    dates: `${shortDate(p.startsOn)} – ${shortDate(p.endsOn)}`,
    status: p.registering
      ? `Register by ${shortDate(p.regCloses)}`
      : p.startsOn > today
        ? `Starts ${shortDate(p.startsOn)}`
        : p.endsOn >= today
          ? `Under way · ends ${shortDate(p.endsOn)}`
          : `Ended ${shortDate(p.endsOn)}`,
    logo: p.logo,
    recLimited: p.recLimited,
    startsOn: p.startsOn,
    register: f.teamSignup && p.registering,
    openable: true,
  }));
  programs.push(...seasons);
  // The Leagues (another organization's programs) its teams are in, or its gyms host: the same public view, opened right here.
  const leagues: ProgramCard[] = f.leagues.map((p) => ({
    id: p.id,
    name: p.name,
    kind: p.kind,
    dates: `${shortDate(p.startsOn)} – ${shortDate(p.endsOn)}`,
    status:
      p.startsOn > today
        ? `Starts ${shortDate(p.startsOn)}`
        : `Under way · ends ${shortDate(p.endsOn)}`,
    logo: p.logo,
    recLimited: false,
    register: false,
    org: p.org,
    openable: p.org === "scenic-city", // the League page is Scenic City's for now
  }));
  return { programs, leagues };
}
