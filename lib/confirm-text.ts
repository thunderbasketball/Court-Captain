// Game confirmations this week → 💬 (SPEC.md section 14): the words the phone's Messages opens with. A team's own text
// has its games this week and the link to log in; the text to several teams' staff has the link only (their games differ).
// Pure. The link is always the live site's: a text is read on somebody else's phone.
export const LIVE_SITE = "https://court-captain.com";
export const loginLink = (org: string) => `${LIVE_SITE}/login/${org}`;

export type TextGame = { date: string; starts: string | null; home: boolean; opponent: string; gym: string | null; court: string | null };

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

// "Sat, Dec 12, 9:00 AM vs Hawks at Action Church, Court 1" ("@ Hawks": away).
const line = (g: TextGame) =>
  `${day(g.date)}, ${g.starts ? clock(g.starts) : "time TBD"} ${g.home ? "vs" : "@"} ${g.opponent}${g.gym ? ` at ${[g.gym, g.court].filter(Boolean).join(", ")}` : ""}`;

export function confirmText(f: { team: string; confirmed: boolean; games: TextGame[]; link: string }): string {
  const one = f.games.length === 1;
  const ask = f.confirmed ? `${f.team}: your game${one ? "" : "s"} this week` : `${f.team}: please confirm your game${one ? "" : "s"} this week`;
  const tap = f.confirmed ? "See your schedule and directions" : "To confirm, log in and tap the green ✓";
  return [f.games.length ? `${ask}:` : `${ask}.`, ...f.games.map(line), "", `${tap}: ${f.link}`].join("\n");
}

// To several teams' staff in one group text: one link, the same one for all or the site's own login page.
export function confirmAllText(links: string[]): string {
  const all = [...new Set(links)];
  return `Coaches: please confirm your games this week. Log in to see your schedule (times, gyms and courts) and tap the green ✓: ${all.length === 1 ? all[0] : `${LIVE_SITE}/login`}`;
}
