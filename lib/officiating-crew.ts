// A day's crew on the officials board (Earl, Dec 31): "scheduled, confirmed", so the Assigner sees quickly who's confirmed.
import type { BoardDay } from "./officiating-schedule";

// Each official on the day's games, ✓ once they've said yes to every one, ✗ if they said no to any, else waiting; by last name.
export type CrewMember = { id: string; name: string; games: number; status: "yes" | "no" | "waiting" };
export function dayCrew(d: BoardDay): CrewMember[] {
  const by = new Map<string, { name: string; answers: (string | null)[] }>();
  for (const g of d.gyms)
    for (const x of g.games)
      for (const s of x.spots)
        if (s.official) (by.get(s.official.id) ?? by.set(s.official.id, { name: s.official.name, answers: [] }).get(s.official.id)!).answers.push(s.answer);
  const last = (n: string) => n.split(" ").slice(-1)[0].toLowerCase();
  return [...by]
    .map(([id, o]) => ({
      id,
      name: o.name,
      games: o.answers.length,
      status: (o.answers.includes("no") ? "no" : o.answers.every((a) => a === "yes") ? "yes" : "waiting") as CrewMember["status"],
    }))
    .sort((a, b) => last(a.name).localeCompare(last(b.name)) || a.name.localeCompare(b.name));
}


// The same, gym by gym (Earl, Dec 31: "show officials by gym"): each gym's officials and whether they've confirmed its games.
export function gymCrews(d: BoardDay): { key: string; place: string; crew: CrewMember[] }[] {
  return d.gyms
    .map((g) => ({ key: g.key, place: g.place, crew: dayCrew({ ...d, gyms: [g] }) }))
    .filter((g) => g.crew.length > 0);
}
