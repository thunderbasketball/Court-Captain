// Centers' plain names and ids, safe in the browser and on the server (lib/centers.ts has the rules).
export type CenterRole = "scores" | "gate";
export const CENTER_ROLES: Record<CenterRole, string> = { scores: "Scorer", gate: "Gate Staff" };
// The Add a team form inside a Center's Teams card (its + opens it).
export const centerAddTeam = (center: string) => `center-add-team-${center}`;
// A Center's gear panel (its Directors, Scorer and Gate Staff).
export const centerGear = (center: string) => `center-gear-${center}`;
