// Live Game Day (preview A): at each gym, the games playing now and up next, from the schedule and the clock (Eastern).
// A game runs from its start until the next game on its court starts (else 55 minutes); a scored game is over.
import type { PublicDay, PublicGame } from "@/lib/public-league";

export const GAME_MINUTES = 55;
const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

export type LiveGym = { gym: string; map: string | null; now: PublicGame[]; next: PublicGame[]; finals: number; total: number };

export function liveGyms(day: PublicDay, nowMin: number): LiveGym[] {
  const byGym = new Map<string, PublicGame[]>();
  for (const g of day.games) {
    const k = g.gym ?? "Gym TBD";
    byGym.set(k, [...(byGym.get(k) ?? []), g]);
  }
  return [...byGym].map(([gym, games]) => {
    const timed = games.filter((g) => g.starts).sort((a, b) => minutes(a.starts!) - minutes(b.starts!));
    const end = (g: PublicGame) => {
      const later = timed.find((x) => x.court === g.court && minutes(x.starts!) > minutes(g.starts!));
      return later ? minutes(later.starts!) : minutes(g.starts!) + GAME_MINUTES;
    };
    const now = timed.filter((g) => !g.final && minutes(g.starts!) <= nowMin && nowMin < end(g));
    // Up next: each court's first game not started yet.
    const next: PublicGame[] = [];
    for (const g of timed)
      if (!g.final && minutes(g.starts!) > nowMin && !next.some((x) => x.court === g.court)) next.push(g);
    return { gym, map: games.find((g) => g.map)?.map ?? null, now, next, finals: games.filter((g) => g.final).length, total: games.length };
  });
}

// Is a game day live at this minute: from 30 minutes before its first game until 30 minutes after its last one starts.
export function isLive(day: PublicDay, nowMin: number): boolean {
  const starts = day.games.map((g) => g.starts).filter((t): t is string => !!t).map(minutes);
  if (!starts.length) return false;
  return nowMin >= Math.min(...starts) - 30 && nowMin <= Math.max(...starts) + GAME_MINUTES + 30;
}
