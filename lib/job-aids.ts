// Job Aids (SPEC.md section 14): short how-tos for a role, opened from 🧰 Job Aids beside your name in the header,
// grouped by role (only the groups for your roles: lib/job-aid-groups.ts). Plain data, safe in the browser; each aid is
// a few sections of bullets, numbered steps or a problem → what-to-do table.

// A picture of a screen (app/JobAidShots.tsx), shown under an item: its index → which picture.
export type ShotKey =
  | "checkin-card"
  | "checkin-code"
  | "checkin-done"
  | "week-confirm"
  | "week-changed"
  | "confirm-checks"
  | "host-gameday"
  | "scoresheets-row"
  | "scoresheet-page"
  | "gate-list"
  | "gate-handed"
  | "scores-enter"
  | "scores-saved";
export type JobAidSection =
  | { title: string; kind: "bullets" | "steps"; lead?: string; items: string[]; shots?: Record<number, ShotKey>; note?: string }
  | { title: string; kind: "table"; lead?: string; head: [string, string]; rows: [string, string][]; note?: string };
export type JobAidRole = "coach" | "host";
// Who an aid is for (lib/job-aid-groups.ts works out which a person has): a Head or Assistant Coach; a hosting site's
// Owners, Admins and Directors of Facilities ("host"); its Gate Workers too ("gate"); its Owners, Admins and Scorers
// ("scores").
export type JobAidNeed = "coach" | "host" | "gate" | "scores";
export type JobAid = { key: string; title: string; who: JobAidRole; need: readonly JobAidNeed[]; intro: string; sections: JobAidSection[] };

// The groups, in this order.
export const JOB_AID_GROUPS: readonly { key: JobAidRole; title: string }[] = [
  { key: "coach", title: "Coaches" },
  { key: "host", title: "Hosting sites" },
];

export const JOB_AIDS: readonly JobAid[] = [
  {
    key: "confirm-week-games",
    title: "Confirming your games for the week",
    who: "coach",
    need: ["coach"],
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
    need: ["coach"],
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
  {
    key: "host-game-day",
    need: ["host"],
    title: "Hosting League games at your gym",
    who: "host",
    intro: "Your gym hosts the League's games. Tell the League when you're open, then use Home → Game Days to see, print and run each Game Day.",
    sections: [
      {
        title: "Before the season",
        kind: "steps",
        lead: "Your organization's Owners, Admins and Directors of Facilities do this once.",
        items: [
          "Facilities → Gyms: add each gym and its courts (for example Main and Aux).",
          "Facilities → Availability → Host games for other organizations: tap Request to host games. The League approves it.",
          "Facilities → Availability: on each Game Day your gym is open, mark it for the League's games with the hours you're open. The League schedules games only inside those hours.",
        ],
        note: "Hours changed after games are scheduled? Tell the League's Scheduler right away.",
      },
      {
        title: "The week of a Game Day",
        kind: "bullets",
        lead: "Home → Game Days has a card for each coming Game Day. Open the date.",
        items: [
          "At our gyms lists every game at your gyms by time, with a check beside each team that confirmed its game (green confirmed, yellow Thursday, red Friday while not).",
          "🖨 By facility prints that day's schedule for your gyms to post at the door and the scorer's table.",
          "From the Friday before, the yellow Scoresheets row prints the scoresheets (see Printing scoresheets).",
          "Home → Documents has the League's rules and a blank scoresheet for spares.",
        ],
        shots: { 0: "host-gameday" },
      },
      {
        title: "On Game Day",
        kind: "bullets",
        items: [
          "At the gate: check coaches in on the Coaches check-in card (see Checking coaches in at the gate).",
          "After each game: enter the final score on the Scores card (see Entering scores).",
        ],
      },
    ],
  },
  {
    key: "host-scoresheets",
    need: ["host"],
    title: "Printing scoresheets",
    who: "host",
    intro: "Every game at your gyms gets its own scoresheet, already filled in with the League, division, date, time, gym, court and both teams' rosters.",
    sections: [
      {
        title: "Print them",
        kind: "steps",
        lead: "Owners, Admins and Directors of Facilities. Scoresheets show from the Friday before the Game Day through the day itself.",
        items: [
          "Home → Game Days, open the date.",
          "In the yellow Scoresheets row, tap your gym (the number is how many games). A new tab opens with a page for every game there, by court and time.",
          "Check the first page: the teams, time and court.",
          "Tap Print (or Save as PDF) and print them all on letter paper.",
        ],
        shots: { 1: "scoresheets-row", 3: "scoresheet-page" },
        note: "Print again after a late change: the sheets are always made from the current schedule and rosters.",
      },
      {
        title: "What's on each sheet",
        kind: "bullets",
        items: [
          "At the top: the score by period (1–4 and OT), the winner and the final score.",
          "Home and Away: a running score 1–100, then the roster with numbers, 5 foul boxes and points by quarter for each player.",
          "Timeouts, team fouls by period, and lines for the two referees, the scorekeeper and the timekeeper.",
          "A team still TBD has blank lines to write in.",
        ],
      },
      {
        title: "If something goes wrong",
        kind: "table",
        head: ["Problem", "What to do"],
        rows: [
          ["No Scoresheets row", "It shows from the Friday before the Game Day, and only for games at your gyms that the League has published."],
          ["A roster is missing players", "Players are added on the team's own page; print again after. Write in anyone added at the gym."],
          ["Need a spare", "Home → Documents → Blank scoresheet."],
        ],
      },
    ],
  },
  {
    key: "host-gate",
    need: ["host", "gate"],
    title: "Checking coaches in at the gate",
    who: "host",
    intro: "Every Head and Assistant Coach checks in at the gate with a 4-digit code from their phone, then gets a coach's armband for the day.",
    sections: [
      {
        title: "Check a coach in",
        kind: "steps",
        lead: "Gate staff (Gate Workers, Directors of Facilities, Owners and Admins) use the Coaches check-in card on Home. It shows on days your gyms have League games.",
        items: [
          "Keep Home open on a phone at the gate. Coaches show up under Waiting, in the order they tapped Check in, each with their team, game time, court and a 4-digit code.",
          "The coach shows the code on their phone. Find their name and compare the codes.",
          "Tap the green ✓ only when the codes match. A different code means it isn't that coach.",
          "Hand them a coach's armband. The card says who to give it to, and they move to Checked in.",
        ],
        shots: { 0: "gate-list", 3: "gate-handed" },
        note: "A code lasts 60 seconds. One check-in covers every game that coach has that day, at any gym.",
      },
      {
        title: "If something goes wrong",
        kind: "table",
        head: ["Problem", "What to do"],
        rows: [
          ["Code expired beside their name", "Ask them to tap Check in again for a new code; they keep their place in line."],
          ["The codes don't match", "Don't check them in. Ask them to show the code on their screen right now."],
          ["A coach isn't on the list", "They haven't tapped Check in, or they aren't the team's Head or Assistant Coach in the app. Send them to their Director."],
          ["No Coaches check-in card", "It shows only on days your gyms have published League games, to gate staff. Ask your Owner for the Gate Worker role."],
        ],
      },
    ],
  },
  {
    key: "host-scores",
    need: ["scores"],
    title: "Entering scores",
    who: "host",
    intro: "After each game, enter the final score so the League's standings and Power Index update. Scores can be entered on or after the Game Day.",
    sections: [
      {
        title: "Enter a final score",
        kind: "steps",
        lead: "Scorers, Owners and Admins of the organization whose gym hosted the game. The Scores card on Home shows the games at your gyms, today first.",
        items: [
          "Home → Scores, open the Game Day. It says how many are left to enter.",
          "Find the game by its time and court. Type the Away score and the Home score from the scoresheet. Scores open 45 minutes after the game starts: until then the game is grayed out.",
          "Tap Save. The game shows the final and Final · entered by your name.",
        ],
        shots: { 1: "scores-enter", 2: "scores-saved" },
        note: "Ties aren't allowed. Check the scoresheet's final again before saving.",
      },
      {
        title: "Forfeits and changes",
        kind: "bullets",
        items: [
          "A team didn't play: check Forfeit beside that team, then Save forfeit. A forfeit can be entered any time, even before 45 minutes.",
          "Wrong score: tap the game, tap Change, fix it and Save. Who changed it is recorded.",
          "Keep the paper scoresheets after the day in case the League asks.",
        ],
      },
      {
        title: "If something goes wrong",
        kind: "table",
        head: ["Problem", "What to do"],
        rows: [
          ["No Scores card", "Ask your Owner to give you the Scorer role."],
          ["A game isn't listed", "Only games at your gyms show, from their Game Day. A game played somewhere else is scored by that gym."],
          ["The scores ended tied", "Check the scoresheet's overtime. A tie can't be saved; ask the League if it really ended tied."],
        ],
      },
    ],
  },
];
