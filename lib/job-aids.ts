// Job Aids (SPEC.md section 14): short how-tos for a role, shown as cards on the team page (coaches first). Plain data,
// safe in the browser; each aid is a few sections of bullets, numbered steps or a problem → what-to-do table.

// A picture of a screen (app/JobAidShots.tsx), shown under an item: its index → which picture.
export type ShotKey = "checkin-card" | "checkin-code" | "checkin-done" | "week-confirm" | "week-changed" | "confirm-checks";
export type JobAidSection =
  | { title: string; kind: "bullets" | "steps"; lead?: string; items: string[]; shots?: Record<number, ShotKey>; note?: string }
  | { title: string; kind: "table"; lead?: string; head: [string, string]; rows: [string, string][]; note?: string };
export type JobAid = { key: string; title: string; who: "coach"; intro: string; sections: JobAidSection[] };

export const JOB_AIDS: readonly JobAid[] = [
  {
    key: "confirm-week-games",
    title: "Confirming your games for the week",
    who: "coach",
    intro: "Within 4 days (96 hours) of your next game, your games for the week pop up in the app. Check them and tap the green check so the League knows you've seen them.",
    sections: [
      {
        title: "Confirm your games",
        kind: "steps",
        lead: "Head and Assistant Coaches each confirm. It covers every team you coach.",
        items: [
          "Open the app. Your games this week pop up: each day's games with the time, your team, the opponent, Home or Away, the gym and court, and Directions.",
          "Check every game: the day, the time and the gym.",
          "Tap the big green check at the bottom (I've seen my games). The pop-up closes.",
        ],
        shots: { 0: "week-confirm" },
        note: "It won't pop up again that week unless a game changes or a new game is added.",
      },
      {
        title: "When a game changes",
        kind: "bullets",
        items: [
          "If the League moves a game (new time, gym, court, opponent or Home/Away), the pop-up comes back.",
          "The changed game is outlined in amber and marked Changed. Read it, then tap the green check again.",
        ],
        shots: { 1: "week-changed" },
      },
      {
        title: "The checks beside team names",
        kind: "bullets",
        lead: "Your team page's Next 10 days, and the League's Game Days, show a check beside each team.",
        items: [
          "Green: that team's coaches confirmed the game.",
          "Yellow: not confirmed yet, from Thursday at 8 AM before the Game Day.",
          "Red: still not confirmed, from Friday at 8 AM.",
          "No check: it's early in the week. The public League page shows only green checks.",
        ],
        shots: { 3: "confirm-checks" },
      },
      {
        title: "If something goes wrong",
        kind: "table",
        head: ["Problem", "What to do"],
        rows: [
          ["Your games never popped up", "It shows only within 4 days of your next published game, to Head and Assistant Coaches. Check your name is in the team's Staff card."],
          ["The rules popped up first", "Read the League rules to the bottom and check I have read the rules; your games come next."],
          ["A game looks wrong", "Confirm what you see, then tell your Director or the League's Scheduler right away."],
        ],
      },
    ],
  },
  {
    key: "game-day-check-in",
    title: "Checking in on Game Day",
    who: "coach",
    intro: "Head and Assistant Coaches check in at the gym's gate with a 4-digit code from the app, then get a coach's armband for the day.",
    sections: [
      {
        title: "Before Game Day",
        kind: "bullets",
        lead: "Check-in only works if the app knows you coach the team.",
        items: [
          "Log in once before Saturday with your cell number and PIN, so you aren't resetting a PIN at the door.",
          "Be on your team's staff as Head Coach or Assistant Coach: your name shows in the team's Staff card.",
          "Know your games: your games for the week pop up in the app; tap the green check to confirm you've seen them.",
        ],
        shots: { 2: "week-confirm" },
      },
      {
        title: "Check in at the gate",
        kind: "steps",
        lead: "Your code lasts 60 seconds, so tap Check in when you're at the gate, not in the parking lot.",
        items: [
          "Open the app when you get to the gym. On Game Day, a Game day check-in card sits at the top of every page.",
          "Tap Check in. A 4-digit code appears under Show this code at the gate, with a countdown.",
          "Show the code to the gate staff. They match it to their list and tap the check.",
          "Get your coach's armband and wear it all day.",
          "Look for the green line: Checked in for today · wear your armband. Each game shows In with the time.",
        ],
        shots: { 0: "checkin-card", 1: "checkin-code", 4: "checkin-done" },
        note: "One check-in covers every game you coach that day, at any gym. You can check in early at any gym to watch other games.",
      },
      {
        title: "If something goes wrong",
        kind: "table",
        head: ["Problem", "What to do"],
        rows: [
          ["The code ran out before the gate saw it", "Tap Check in again for a new code. You keep your place in line."],
          ["The gate says the code doesn't match", "Show the code on your screen right now; an old one won't work."],
          ["No check-in card in the app", "You aren't listed as Head or Assistant Coach, or your game isn't published yet. Ask your Director."],
          ["You can't log in or forgot your PIN", "Ask your Director to reset your login. Then log in with PIN 1234 and choose a new one."],
        ],
      },
    ],
  },
];
