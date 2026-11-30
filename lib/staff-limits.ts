// How many people a team may have in a staff role (Earl, Nov 30): one each, except Kindergarten and 1st Grade teams,
// which may have 2 Assistant Coaches (1 Head Coach, 2 Assistant Coaches, a Team Manager and a Team Parent). A team's
// grade is its top grade. Safe for the browser (no server code).
import { gradeSort } from "./team-names";

export const twoAssistants = (grades: readonly string[]) => {
  const top = grades.length ? Math.max(...grades.map(gradeSort)) : NaN;
  return top === 0 || top === 1;
};
export const staffLimit = (role: string, grades: readonly string[]) => (role === "AsstCoach" && twoAssistants(grades) ? 2 : 1);
