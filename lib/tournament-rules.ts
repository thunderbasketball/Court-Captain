// CourtCredit's shared pieces (Dec 25): the levels, grades, credits and who-can-play rule, used by the server
// (lib/tournaments.ts) and the Tournaments card on the phone.
export const LEVELS = ["Local", "Regional", "National"] as const;
export type Level = (typeof LEVELS)[number];
export const GRADES = ["K", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"] as const;

export type Tournament = {
  id: string;
  name: string;
  startsOn: string; // YYYY-MM-DD
  endsOn: string;
  location: string;
  level: Level;
  boysGrades: string[];
  girlsGrades: string[];
  feeCents: number;
  credits: number;
  link: string | null;
  status: "approved" | "pending";
  addedBy: string;
  mine: boolean; // added by the viewer
  addedAt: string;
  approvedBy: string | null;
};

export type TournamentInput = {
  name: unknown;
  startsOn: unknown;
  endsOn?: unknown; // blank: start + 2 days
  location: unknown;
  level: unknown;
  boysGrades: unknown;
  girlsGrades: unknown;
  fee: unknown; // dollars, as typed
  link?: unknown;
  confirmDifferent?: unknown; // "this is a different event" than a similar one that weekend
};

export const creditsOf = (feeCents: number) => Math.round(feeCents / 100) / 100; // $300.00 → 3
export const creditsLabel = (c: number) => (Number.isInteger(c) ? String(c) : c.toFixed(2).replace(/0$/, ""));

const rank = (l: string) => LEVELS.indexOf(l as Level);
// Whether a team can play a tournament: the event's level is at or below the team's, and it has the team's gender at its grade.
export function canPlay(team: { level: string | null; gender: string; grade: string }, t: Pick<Tournament, "level" | "boysGrades" | "girlsGrades">) {
  if (rank(team.level ?? "") < 0 || rank(t.level) > rank(team.level ?? "")) return false;
  const grades = team.gender === "Boys" ? t.boysGrades : team.gender === "Girls" ? t.girlsGrades : [];
  return grades.includes(team.grade);
}

