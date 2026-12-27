// The person registering's role on a team (Earl, Dec 27), with what each does; shown on the form. Whatever they pick,
// they're the new organization's Owner. Not the Head Coach: they enter the Head Coach's name and cell.
export const MY_ROLES = [
  { key: "OrgDirector", label: "Org Director", about: "Manages the organization, can manage the team and staff, and registers teams." },
  { key: "HeadCoach", label: "Head Coach", about: "Manages the team and staff, and can register the team for events personally." },
  { key: "AsstCoach", label: "Assistant Coach", about: "Manages the team, and can register the team for events personally." },
  { key: "Manager", label: "Team Manager", about: "Manages the team and staff, and can register the team for events personally." },
] as const;
export type MyRole = (typeof MY_ROLES)[number]["key"];
