// An event's own team registration link, by its start year and name (Earl, Dec 27): /register-team/scenic-city?program=2027-SC-March-Shootout.
// Old links by number (?program=5) still work.

// "2027-SC-March-Shootout" from "SC March Shootout" starting 2027-03-13; no start date: the name alone.
export function eventSlug(name: string, startsOn: string | null | undefined) {
  const words = name.replace(/['’]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return startsOn && /^\d{4}/.test(startsOn) ? `${startsOn.slice(0, 4)}-${words}` : words;
}

export function eventLink(org: string, p: { id: string; name: string; startsOn?: string | null }) {
  return `/register-team/${org}?program=${eventSlug(p.name, p.startsOn) || p.id}`;
}

// The event a link names: by number, by year and name, or by name alone (case doesn't matter). Two with the same
// year and name: the first (the list is in start order).
export function findEvent<P extends { id: string; name: string; startsOn: string | null }>(list: P[], param: string | undefined) {
  if (!param) return undefined;
  const want = param.trim().toLowerCase();
  return (
    list.find((p) => p.id === param) ??
    list.find((p) => eventSlug(p.name, p.startsOn).toLowerCase() === want) ??
    list.find((p) => eventSlug(p.name, null).toLowerCase() === want)
  );
}
