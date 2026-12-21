// The parts of a team's page the new site opens on their own (Earl, Dec 21): ⚙️ on Staff and Roster, and the team's
// tools row: Uniforms, Practices, Playbook, its logo, Edit team (and Delete), Register (and the Cart); "next": Next 10 days.
// `?edit=<team id>:<part>`.
export const TEAM_PARTS = ["staff", "roster", "next", "uniforms", "practices", "playbook", "logo", "team", "register"] as const;
export type TeamPart = (typeof TEAM_PARTS)[number];
// What a team page draws with `only`: one part, or "tools": the tools row's buttons, only those it has (Earl, Dec 21).
export type TeamOnly = TeamPart | "tools";
export const isTeamPart = (x: unknown): x is TeamPart => (TEAM_PARTS as readonly unknown[]).includes(x);
