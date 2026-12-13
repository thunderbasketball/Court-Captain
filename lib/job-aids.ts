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
  | "scores-saved"
  | "scores-locked"
  | "rate-officials"
  | "officials-card"
  | "pay-editor"
  | "grid-conflicts"
  | "no-home-gym"
  | "reftown-preview"
  | "metrics-drill"
  | "officials-search"
  | "tbd-name";
export type JobAidSection =
  | { title: string; kind: "bullets" | "steps"; lead?: string; items: string[]; shots?: Record<number, ShotKey>; note?: string }
  | { title: string; kind: "table"; lead?: string; head: [string, string]; rows: [string, string][]; note?: string };
export type JobAidRole = "everyone" | "coach" | "host" | "league" | "officials";
// Who an aid is for (lib/job-aid-groups.ts works out which a person has): a Head or Assistant Coach; a hosting site's
// Owners, Admins and Directors of Facilities ("host"); its Gate Workers too ("gate"); its Owners, Admins and Scorers
// ("scores"); a League's Directors of Events and Schedulers ("league"); an officials group's Directors of Officials and
// Schedulers ("officials"); anyone who officiates for a group ("referee").
// "everyone": every signed-in person (parents too).
export type JobAidNeed = "everyone" | "coach" | "host" | "gate" | "scores" | "league" | "officials" | "referee";
export type JobAid = { key: string; title: string; who: JobAidRole; need: readonly JobAidNeed[]; intro: string; sections: JobAidSection[] };

// The groups, in this order.
export const JOB_AID_GROUPS: readonly { key: JobAidRole; title: string }[] = [
  { key: "everyone", title: "Everyone" },
  { key: "coach", title: "Coaches" },
  { key: "host", title: "Hosting sites" },
  { key: "league", title: "League staff" },
  { key: "officials", title: "Officials" },
];

export const JOB_AIDS: readonly JobAid[] = [
  {
    key: "home-screen",
    title: "Add CourtCaptain to your home screen",
    who: "everyone",
    need: ["everyone"],
    intro: "Put CourtCaptain on your phone's home screen and it opens like an app: full screen, with its own icon, one tap away. Nothing to download from an app store.",
    sections: [
      {
        title: "iPhone or iPad (Safari)",
        kind: "steps",
        items: [
          "Open CourtCaptain in Safari.",
          "Tap Share at the bottom (the square with an arrow up). On newer iPhones, tap ⋯ first, then Share.",
          "Scroll down and tap Add to Home Screen.",
          "Turn on Open as Web App if you see it, then tap Add.",
          "Open CourtCaptain from your home screen and log in once.",
        ],
        note: "In Chrome on an iPhone: tap Share (top right) → Add to Home Screen. Opened from a link in Facebook, Instagram or Gmail? Tap ⋯ → Open in Safari first.",
      },
      {
        title: "Android (Chrome)",
        kind: "steps",
        items: [
          "Open CourtCaptain in Chrome.",
          "Tap Install CourtCaptain if the app offers it. Or tap ⋮ (top right) → Add to Home screen (or Install app).",
          "Tap Install or Add.",
          "Open CourtCaptain from your home screen and log in once.",
        ],
      },
      {
        title: "Good to know",
        kind: "bullets",
        items: [
          "The app asks once on each phone, a few seconds after a page opens, and never while you're using it from the home screen.",
          "Got it: it asks again in 7 days if you're still using the browser. Not now: in 24 hours.",
          "From the home screen you log in once; you stay logged in there, apart from the browser.",
          "To translate a page, use the browser (see Reading the app in your language).",
        ],
      },
      {
        title: "If something goes wrong",
        kind: "table",
        head: ["Problem", "What to do"],
        rows: [
          ["No Add to Home Screen", "Make sure you're in Safari (iPhone) or Chrome (Android), not inside another app's browser."],
          ["It opens with the browser's bars", "Remove the icon and add it again; on an iPhone, turn on Open as Web App."],
          ["It asks me to log in", "That's once: the home-screen app keeps its own login apart from the browser."],
        ],
      },
    ],
  },
  {
    key: "translate-page",
    title: "Reading the app in your language",
    who: "everyone",
    need: ["everyone"],
    intro: "The app is in English, but your phone's browser can translate any page into Spanish or another language. Translation is done by your phone, not the app, so a word may come out a little odd.",
    sections: [
      {
        title: "iPhone (Safari)",
        kind: "steps",
        items: [
          "Open the app in Safari.",
          "Tap the page menu at the left of the address bar (the AA icon, or the page icon with lines).",
          "Tap Translate to Spanish (or your language). The first time, tap Enable Translation.",
          "To go back to English, open the same menu and tap View Original.",
        ],
        note: "Don't see Translate? Settings → General → Language & Region: add your language, then try again.",
      },
      {
        title: "Android (Chrome)",
        kind: "steps",
        items: [
          "Open the app in Chrome.",
          "Tap ⋮ (top right), then Translate… (or tap the translate bar at the bottom if it shows up).",
          "Pick your language. Every page you open after that is translated too.",
          "To go back to English, tap ⋮ → Translate… again and pick English, or tap Show original.",
        ],
        note: "To translate every page without asking: in the translate bar, tap ⚙ and turn on Always translate.",
      },
      {
        title: "On a computer (Chrome or Edge)",
        kind: "steps",
        items: ["Right-click anywhere on the page and pick Translate to Español (or your language).", "Or click the translate icon in the address bar."],
      },
      {
        title: "Good to know",
        kind: "bullets",
        items: [
          "Everything you type (names, notes, messages) is saved as you typed it. Translation only changes what you see.",
          "Team names, people's names, REC and COMP may stay in English. That's on purpose so they match the schedule.",
          "Translation only works in the browser (Safari or Chrome). If you open the app from an icon on your home screen, open it in the browser to translate.",
        ],
      },
      {
        title: "If something goes wrong",
        kind: "table",
        head: ["Problem", "What to do"],
        rows: [
          ["No Translate option", "Make sure you're in Safari or Chrome (not a home-screen icon), and that your phone has your language added."],
          ["A word looks wrong or stays in English", "Translation is done by your phone. Tap View Original (iPhone) or Show original (Android) to see the English."],
          ["A number or time didn't change after you tapped something", "Pull down to refresh the page; it translates again."],
        ],
      },
    ],
  },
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
        lead: "Head Coaches, Assistant Coaches and Team Managers each confirm. It covers every team you're on the staff of.",
        items: [
          "Open the app. Your games this week pop up: each day's games with the time, your team, the opponent, Home or Away, the gym and court, and Directions.",
          "Check every game: the day, the time and the gym.",
          "Tap the big green check at the bottom (I've seen my games). The pop-up closes.",
        ],
        shots: { 0: "week-confirm" },
        note: "It comes before anything else in the app, and stays until you tap the check. It won't pop up again that week unless a game changes or a new game is added.",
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
          ["Your games never popped up", "It shows only within 4 days of your next published game, to Head Coaches, Assistant Coaches and Team Managers. Check your name is in the team's Staff card."],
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
          "From the Friday before, a Scoresheets card at the top of Home prints them (see Printing scoresheets).",
          "Home → Documents has the League's rules and a blank scoresheet for spares.",
        ],
        shots: { 0: "host-gameday" },
      },
      {
        title: "On Game Day",
        kind: "bullets",
        items: [
          "At the gate: check coaches in on the Coaches check-in card (see Checking coaches in at the gate).",
          "After each game: enter the final score on the Scores card (see Entering scores). It takes the Scoresheets card's place once your first game starts, with the scoresheet links on it until every game is entered.",
          "Paying the officials: the Officials card, just under Scores, shows who's working your gyms and what you owe each (see Paying officials on Game Day).",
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
        lead: "Owners, Admins, Directors of Facilities and Scorers. From the Friday before the Game Day, a Scoresheets card sits at the top of Home.",
        items: [
          "Home → Scoresheets (at the top, where Scores goes on Game Day).",
          "Tap your gym (the number is how many games). A new tab opens with a page for every game there, by court and time.",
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
          "Each team's name has its level in front: REC (black letters in a black outline) or COMP (white letters on a black box).",
          "⛔ A player or coach suspended for that game (after an ejection) is boxed under their team's name with the rule, and a suspended player's line says ⛔ SUSPENDED. Don't let them play or coach.",
        ],
      },
      {
        title: "If something goes wrong",
        kind: "table",
        head: ["Problem", "What to do"],
        rows: [
          ["No Scoresheets card", "It shows from the Friday before the Game Day, for games placed at your gyms. Once the first game starts it moves onto the Scores card until every game is entered."],
          ["A roster is missing players", "Players are added on the team's own page; print again after. Write in anyone added at the gym."],
          ["Need a spare", "Home → Documents → Blank scoresheet."],
          ["Players were written in at the table", "When you enter the score, tap + Players written in under the game and say who: the team's organization and the League fix the roster."],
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
          "Open your gym: its games still to enter are listed by time; entered ones fold into ✓ Completed below them. Find the game by its time and court. Type the Home score (on top, as on the scoresheet) and the Away score. Scores open 45 minutes after the game starts: until then the game is grayed out.",
          "Tap Save. The game shows the final and Final · entered by your name.",
        ],
        shots: { 1: "scores-enter", 2: "scores-saved" },
        note: "Ties aren't allowed. Check the scoresheet's final again before saving.",
      },
      {
        title: "Forfeits and changes",
        kind: "bullets",
        shots: { 0: "scores-locked" },
        items: [
          "A team didn't play: check Forfeit beside that team, then Save forfeit. A forfeit can be entered any time, even before 45 minutes.",
          "Wrong score: tap the game, tap Change, fix it and Save. Who changed it is recorded.",
          "After the Game Day (once the Scores card is gone): Home → 📅 Game Days → the played day → ✏️ Correct scores. It's there for 7 days.",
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
  {
    key: "rate-officiating",
    title: "Rating the officiating",
    who: "coach",
    need: ["coach"],
    intro: "Head Coaches rate the officiating of each League game their team plays, from 1 (worst) to 5 (best). It takes a few seconds and helps the League improve its officials.",
    sections: [
      {
        title: "Rate a game",
        kind: "steps",
        lead: "It pops up from 45 minutes after your game starts (right after your games to confirm, if any): the next time you open the app, or on a page you left open when you come back to it. If you're on a public page or your login ran out, a pop-up asks you to log in and rate.",
        items: [
          "Each game you played shows its day, time, gym and the two teams.",
          "Tap 1 to 5 for each game: 1 Worst, 2 Poor, 3 OK, 4 Good, 5 Best.",
          "Tap Save ratings. It closes once every game has a rating.",
        ],
        shots: { 1: "rate-officials" },
        note: "You rate each game once. Your rating isn't shown to the other team or the officials. A forfeit isn't rated.",
      },
    ],
  },
  {
    key: "host-officials-pay",
    title: "Paying officials on Game Day",
    who: "host",
    need: ["host", "scores"],
    intro: "Your organization pays the officials who work your gyms. On a Game Day, the Officials card shows who they are, how to reach them, the games they'll work and what you owe each.",
    sections: [
      {
        title: "On Game Day",
        kind: "steps",
        lead: "Owners, Admins and Scorers. The card shows only on a day your gyms have games.",
        items: [
          "Home → Officials (just under Scores). Its title shows how many officials and the day's total owed.",
          "Each official shows their Level, cell (tap to call) and email, and each game they'll work: time, teams, court, and ✓ once they confirmed it.",
          "Pay each official the amount owed beside their name before they leave.",
        ],
        shots: { 1: "officials-card" },
      },
      {
        title: "How the amount is worked out",
        kind: "bullets",
        items: [
          "The League sets a pay per game for each Level (Certified, Experienced, Student).",
          "Owed = that rate for each game they'll work at your gyms that day.",
          "A game they said they can't make is crossed out and not counted.",
        ],
      },
      {
        title: "If something goes wrong",
        kind: "table",
        head: ["Problem", "What to do"],
        rows: [
          ["Games without a rate", "The League hasn't set a rate for that official's Level. Ask the League's Director of Events."],
          ["An official isn't listed", "They aren't assigned to your games in the app. Ask the officials group's Scheduler."],
          ["A different official showed up", "Pay who worked, and tell the officials group so their schedule is fixed."],
        ],
      },
    ],
  },
  {
    key: "league-officials-pay",
    title: "Setting officials' pay",
    who: "league",
    need: ["league"],
    intro: "Set what an official earns per game at each Level. Hosting sites see what they owe on their Game Day Officials card.",
    sections: [
      {
        title: "Set the rates",
        kind: "steps",
        lead: "Directors of Events. Once per League; change them any time.",
        items: [
          "Programs → the League's gear → Officials.",
          "Tap 💵 Officials' pay.",
          "Type the pay per game for Certified, Experienced and Student (for example 30, 25, 20). Leave one blank to clear it.",
          "Tap Save pay. Who set it is recorded.",
        ],
        shots: { 2: "pay-editor" },
        note: "Recruits don't officiate, so they have no rate.",
      },
    ],
  },
  {
    key: "league-grid",
    title: "Checking games on the Grid",
    who: "league",
    need: ["league"],
    intro: "The Scheduler's Grid shows every game by gym, court and time. Tap any game to see its conflicts, and place the games that have no home gym.",
    sections: [
      {
        title: "See a game's conflicts",
        kind: "steps",
        items: [
          "Scheduler → the Game Day → Grid (or the Scheduler View).",
          "Tap a game. Published games can be tapped too; they just can't be moved.",
          "The Conflicts box above the gyms lists everything about it. Red is to fix, yellow is allowed but tight, gray is fine.",
          "Tap ✕ (or the game again) to close it.",
        ],
        shots: { 2: "grid-conflicts" },
      },
      {
        title: "What the colors mean",
        kind: "table",
        head: ["Color", "Meaning"],
        rows: [
          ["Red", "Same team or coach at the same time, back to back at another gym, a schedule request for that time, or a court not approved for the division."],
          ["Yellow", "Only one game's break from another game of theirs at another gym."],
          ["Amber", "Not at the home team's gym, or no opponent yet (TBD)."],
          ["Gray", "Their other games that day that are fine."],
        ],
      },
      {
        title: "Games with no home gym",
        kind: "bullets",
        lead: "A game has no home gym when the home team's school or organization has no gym open that day for its division.",
        items: [
          "Each gym's card lists them at the bottom until they're placed: No home gym: suggested here, then No home gym: not suggested here (with why).",
          "Drag one into a slot at any gym. Once placed, it leaves every list.",
        ],
        shots: { 0: "no-home-gym" },
      },
    ],
  },
  {
    key: "league-reftown",
    title: "Sending games to RefTown",
    who: "officials",
    need: ["officials"],
    intro: "Export a Game Day's games as a RefTown file (.xlsx) for the referee assignor, after checking a preview.",
    sections: [
      {
        title: "Export a Game Day",
        kind: "steps",
        items: [
          "Your officials group\u2019s Home → Games to officiate → ⬇ RefTown → ⬇ RefTown beside the day.",
          "Check the preview: questions are flagged (a TBD opponent, a gym with no RefTown name, a 1-person game).",
          "Tap ✕ on any row to leave it out of the file (↺ puts it back).",
          "Download the .xlsx and upload it to RefTown.",
        ],
        shots: { 1: "reftown-preview" },
      },
      {
        title: "Set up once",
        kind: "bullets",
        items: [
          "Games to officiate → ⬇ RefTown → RefTown settings: the referee assignor (on every game).",
          "📍 RefTown gyms: what RefTown calls each court, and uncheck a court to leave it out of RefTown.",
        ],
      },
    ],
  },
  {
    key: "league-metrics",
    title: "Seeing who's behind",
    who: "league",
    need: ["league"],
    intro: "Home's Metrics show how many rosters are complete, how many coaches confirmed their games, and how many staff read the rules. Each one opens down to the people.",
    sections: [
      {
        title: "Find who hasn't done it",
        kind: "steps",
        items: [
          "Home → Metrics. Tap a tile: rosters complete, confirmed their week's games, or read the League rules.",
          "Tap an organization to see its teams, fewest done first.",
          "Tap a team: ✓ with the date and time each person did it, ✗ Not yet for the rest.",
          "Rosters: each team not complete says what's missing (players, birthdates, numbers, a number used twice).",
        ],
        shots: { 2: "metrics-drill" },
        note: "Remind coaches to finish rosters sends them a reminder.",
      },
    ],
  },
  {
    key: "officials-find-add",
    title: "Finding and adding officials",
    who: "officials",
    need: ["officials"],
    intro: "Your officials are listed by Level on the Officials card. Search to find one fast, and add new ones even before you know their full name.",
    sections: [
      {
        title: "Find an official",
        kind: "steps",
        items: [
          "Open the Officials card.",
          "Type in Search officials: part of a name, cell, email or User ID.",
          "Only the matches show, in their Level groups (Inactive too). Tap one to open their details.",
          "Clear the box to see everyone again.",
        ],
        shots: { 1: "officials-search" },
      },
      {
        title: "Add an official",
        kind: "bullets",
        items: [
          "Tap + on the Officials card: first name, last name, cell, email (optional) and Level.",
          "Nicknames are fine in quotes or parentheses: Quinn (Snow) or Chris \"CJ\" Jones.",
          "Don't know a name yet? Type TBD. They're asked for it the first time they open the app.",
          "No email? They're asked for it at their first login too.",
        ],
        shots: { 2: "tbd-name" },
      },
    ],
  },
  {
    key: "host-incidents",
    title: "Technicals, ejections and players written in",
    who: "host",
    need: ["scores"],
    intro: "When you enter a score, note any technical fouls or ejections, and any players the team wrote in on the scoresheet. The League's suspension rules follow from what you note.",
    sections: [
      {
        title: "Note a technical or ejection",
        kind: "steps",
        lead: "Under each game on Scores (or ✏️ Correct scores after the Game Day). Add as many as happened.",
        items: [
          "Tap + Technical or ejection under the game.",
          "Pick the team, then 🟨 Technical or 🟥 Ejection.",
          "Pick who it's on: Player or Coach (then pick the name from the team's list), or Bench or Fan (type the name). Who it's on is required.",
          "Add a note if you like (what happened), then tap Add. The form stays open for the next one; Close when done.",
        ],
        note: "Noted by mistake? Tap ✕ on it, until the officials have answered it.",
      },
      {
        title: "The officials confirm it",
        kind: "bullets",
        items: [
          "Each one shows ⏳ Waiting for the officials to confirm. The game's officials are asked the next time they open the app.",
          "✓ Confirmed by (their name) once they agree; ⚠ Rejected by (their name) and why if they don't. The League then settles it.",
          "When an official reports one, you get a pop-up to check it: ✓ Confirm (a note if you like), or type what's wrong and ✗ Reject.",
          "If you both report the same one, it's confirmed on its own.",
        ],
      },
      {
        title: "Ejections and suspensions",
        kind: "table",
        lead: "The League's rules. The app counts each person's ejections in the League as soon as one is noted.",
        head: ["Ejection", "Suspension"],
        rows: [
          ["1st", "The team's next game. A coach may watch from the stands; a player may sit on the bench, not dressed out."],
          ["2nd or later", "OUT of the gym for the League's next 3 Game Days. A coach misses every team they coach."],
        ],
        note: "Suspended players and coaches show on the scoresheet, Game Days, the officials' games and the coaches' schedules.",
      },
      {
        title: "Players written in",
        kind: "steps",
        lead: "A team wrote players on the scoresheet who weren't on the printed roster.",
        items: [
          "Under the game, tap + Players written in.",
          "Pick the team, then type the details: who (name and number) and why. Tap Report.",
          "It goes to To Do (red) for the team's organization and the League. They fix the roster and tap Fixed ✓.",
        ],
      },
    ],
  },
  {
    key: "host-gym-notes",
    title: "Gym notes and basketballs",
    who: "host",
    need: ["host"],
    intro: "Tell every team playing at your gym what they need to know (parking, doors, a court change), and whether your gym provides the game basketballs.",
    sections: [
      {
        title: "Post a gym note",
        kind: "steps",
        lead: "Owners, Admins and Directors of Facilities.",
        items: [
          "Home → 📌 Gym notes (the top card): tap + Note (or Edit) on the gym.",
          "Type 1 or 2 bullet points.",
          "Pick when it ends: Just today, or Until a date and time. Tap Save note.",
        ],
        note: "It shows on every game at that gym (team cards, Game Days, Scores, the week's games, the public schedule) until it ends. Edit or Remove note any time.",
      },
      {
        title: "Basketballs",
        kind: "bullets",
        items: [
          "Home → Facilities → Gyms → open the gym: tick 🏀 We provide the game basketballs, or tap coaches bring their own.",
          "Every game at the gym then tells its coaches which it is: \"🏀 Coaches bring their own basketballs\" or \"🏀 The gym provides the basketballs: NO outside balls allowed in the gym\".",
        ],
      },
    ],
  },
  {
    key: "host-reports",
    title: "Game Day Report and officiating at your gyms",
    who: "host",
    need: ["host", "league"],
    intro: "After a Game Day, check that everything was taken care of at each gym, and see how coaches rated the officiating.",
    sections: [
      {
        title: "📋 Game Day Report",
        kind: "steps",
        lead: "The League's Owners, Admins and Directors of Events see every gym; a hosting site's staff (Owners, Admins and Directors) see their own gyms. From the first tip-off, for a week.",
        items: [
          "Home → 📊 Reports (just above What's New) → 📋 Game Day Report.",
          "The tiles on top: scores in and how fast, coaches checked in, forfeits, games short of officials, teams that confirmed, the officiating average, late scores.",
          "Each gym shows green (on target), amber (close) or red (needs work) chips, including 🟨 technicals and 🟥 ejections. Open a gym for every game.",
          "Below: Missing scores, Forfeits, No coach checked in, Short of officials, Technicals & ejections and 📝 Officials' notes.",
          "Share (the round icon at the top) makes the League's picture to send to organizations: Share on a phone, or Save.",
        ],
      },
      {
        title: "🦓 Officiating Report",
        kind: "bullets",
        items: [
          "Home → 📊 Reports → 🦓 Officiating Report (at a hosting site: Officiating Report: our gyms, for its Owners, Admins and Directors).",
          "Head Coaches rate each game 1 (worst) to 5 (best). Coaches are never named.",
          "Open a gym for its average against the League's, games both benches were unhappy or happy with, and each official who worked there. All gyms compares every League gym (yours marked ⭐).",
          "League staff also see Coach Habits: how each coach usually rates, so a tough or easy grader is easy to spot.",
        ],
      },
      {
        title: "💵 Officials' Pay",
        kind: "steps",
        lead: "A hosting site's staff see all its gyms; a Center's Director, Scorer and Gate Staff see their own Center's.",
        items: [
          "Home → 📊 Reports → 💵 Officials' Pay.",
          "Open a date (newest first): the total owed, each gym's total, then each official's games and pay.",
          "Tap an official's name for their cell and email: 📞 Call, 📱 Text or ✉️ Email them.",
          "Check the amber notes: games with no official down or no pay rate aren't in the total.",
        ],
      },
    ],
  },
  {
    key: "league-weekly-emails",
    title: "Weekly emails to coaches",
    who: "league",
    need: ["league"],
    intro: "The League's reminder emails go out on their own each week, only to the coaches (and staff) who still need to act. Set them once.",
    sections: [
      {
        title: "Set them up",
        kind: "steps",
        items: [
          "Open the League's gear → 📧 Weekly Emails Setup.",
          "For each email: tick On, then pick the day(s) and time (Eastern). Changes save at once.",
          "Open ✉️ The email to read it. Send test to me sends it only to you.",
        ],
      },
      {
        title: "The emails",
        kind: "table",
        head: ["Email", "Who and when"],
        rows: [
          ["📅 Confirm your schedule", "Coaches who haven't confirmed their week: from the day and time set, then every 12 hours until they confirm or the game starts."],
          ["⚠️ Schedule change", "Coaches whose game changed after they confirmed: Thursday and Friday, noon and midnight, until they confirm the change."],
          ["📋 Roster not complete", "Coaches and organization staff of teams with a game coming and a roster not finished: every day at the time set."],
          ["📝 Get Registered", "Teams not ALL Season that haven't registered for the next Game Day: on the days set, telling them to register by 9 PM the Sunday before."],
          ["🦓 Rate the officiating", "Head Coaches who haven't rated a game they played: once a week."],
        ],
      },
      {
        title: "Check what went out",
        kind: "bullets",
        items: [
          "📜 Sent log under each email (it shows the last time it went out): every send, newest first, with ✓ how many teams took action since (confirmed, rosters done, registered, rated). Tap one to see who it went to: a green ✓ beside each team that did it.",
          "Not sent, and why, if the email service refused it. Nobody to send to: nothing goes out.",
        ],
      },
    ],
  },
  {
    key: "league-settle",
    title: "Settling technicals, ejections and roster errors",
    who: "league",
    need: ["league", "officials"],
    intro: "When the Scorer and the officials disagree about a technical or ejection, or players were written in on a scoresheet, it comes to you to settle.",
    sections: [
      {
        title: "Technicals & ejections to settle",
        kind: "steps",
        lead: "The League: Home → To Do (Owners and Admins). An officials group's Schedulers: the top of Games to officiate.",
        items: [
          "Open Technicals & ejections to settle. Each shows the game, who it's on, who reported it, and who rejected it and why.",
          "Check with both sides (and the scoresheet).",
          "Tap It stands, or Remove it. Removed, it counts for nothing, suspension included. Who settled it is kept.",
        ],
      },
      {
        title: "Players written in",
        kind: "steps",
        lead: "Home → To Do → Players written in (red): for the team's organization and the League.",
        items: [
          "Read the details: the game, the team and who was written in.",
          "Fix the team's roster (add the player, or sort out why they played).",
          "Tap Fixed ✓. Who fixed it shows on the game.",
        ],
      },
    ],
  },
  {
    key: "coach-suspensions",
    title: "Schedule changes, gym notes and suspensions",
    who: "coach",
    need: ["coach"],
    intro: "Your schedule tells you more than the time and gym: changes after you confirmed, what to know about the gym, and anyone suspended.",
    sections: [
      {
        title: "On each game",
        kind: "bullets",
        items: [
          "⚠️ Schedule change: if a game changes (or one is added) after you confirmed your week, the pop-up comes back with it marked Changed or New. Pass it on to your families, then tap the green check.",
          "📌 The gym's note (parking, doors, a court change) and 🏀 who brings the basketballs.",
          "⛔ Suspended: a player or coach who can't play or coach that game after an ejection, by name.",
        ],
      },
      {
        title: "Suspension rules",
        kind: "table",
        head: ["Ejection", "Suspension"],
        rows: [
          ["1st", "Your team's next game. A coach may watch from the stands; a player may sit on the bench, not dressed out."],
          ["2nd or later", "OUT of the gym for the League's next 3 Game Days. A coach misses every team they coach."],
        ],
        note: "Think it's wrong? Ask the League: the Scorer and the officials both check each one.",
      },
    ],
  },
  {
    key: "officials-board",
    title: "Games to officiate: red games and who worked",
    who: "officials",
    need: ["officials"],
    intro: "Keep every game covered, fix who really worked after the day, and settle disagreements about technicals and ejections.",
    sections: [
      {
        title: "What red means",
        kind: "bullets",
        items: [
          "Games to officiate flashes red, and so does its day, only while a game within the next 96 hours (4 days) has an open referee spot.",
          "Open spots on later games show \"n open\" in amber on the gym, without flashing.",
        ],
      },
      {
        title: "Played games: who worked",
        kind: "steps",
        items: [
          "Home → Games to officiate → Played games (the last 14 days, newest first).",
          "In each referee spot, pick who actually officiated, or Nobody. It saves at once.",
        ],
        note: "Pay, game counts and the Officiating Report go by it.",
      },
      {
        title: "Your group's Officiating Report",
        kind: "bullets",
        items: [
          "Home → 🦓 Officiating Review (Owners, Admins, Director of Officials): how coaches rate your officials' games against the League.",
          "Technicals & ejections to settle sits at the top of Games to officiate when the Scorer and an official disagree: tap It stands or Remove it.",
        ],
      },
    ],
  },
  {
    key: "referee-report",
    title: "Accepting games, team conflicts, and reporting technicals, ejections and notes",
    who: "officials",
    need: ["referee"],
    intro: "After a League game you worked, report any technical or ejection, and leave a note for the League and the host if something needs their attention.",
    sections: [
      {
        title: "Accept your games",
        kind: "steps",
        lead: "When an assigner puts you on a game, the app asks you the next time you open it.",
        items: [
          "🦓 Your new games to officiate pops up: each game's day, time, gym, teams, your referee spot and partner.",
          "Tap ✓ Accept, or ✗ Can't make it, for each game, or ✓ Accept all at the top. It closes once each is answered.",
          "Changed your mind? My Games → tap ✓ or ✗ beside the game, until it starts. Your assigner sees it on the board.",
        ],
      },
      {
        title: "Mark a team conflict",
        kind: "steps",
        lead: "A team you shouldn't officiate: a family member plays on it, you coach it…",
        items: [
          "My Games (or My dashboard) → 🚫 My team conflicts → + Add conflict.",
          "Pick the team: the teams in the Leagues your group officiates, by grade.",
          "Say what the conflict is (required), then Save. ✕ takes it off.",
        ],
        note: "Your assigners see it on the board, and the app won't put you on that team's games.",
      },
      {
        title: "Report a technical or ejection",
        kind: "steps",
        lead: "My Games → Past games: 🟨 technicals, ejections & notes (your League games from the past 7 days).",
        items: [
          "Find the game and tap + Technical or ejection.",
          "Pick the team, then 🟨 Technical or 🟥 Ejection.",
          "Pick who it's on: Player or Coach (pick the name from the list), or Bench or Fan (type the name).",
          "Add a note if you like, then tap Add. Add as many as happened; Close when done.",
        ],
        note: "The Scorer confirms it. If the Scorer already noted the same one, yours confirms theirs.",
      },
      {
        title: "Check the Scorer's",
        kind: "bullets",
        items: [
          "When the Scorer notes one on your game, a pop-up asks you the next time you open the app.",
          "✓ Confirm (add a note if you like), or type what's wrong and ✗ Reject. A rejected one goes to the League and your Schedulers to settle.",
          "You can't close the pop-up until each one is answered.",
        ],
      },
      {
        title: "Leave a game note",
        kind: "steps",
        items: [
          "Under the game, tap + Game note.",
          "Type it (a delay, the court, a bench, the crowd, equipment) and tap Save note.",
          "The League and the hosting site's staff see it in the Game Day Report and on Scores. ✕ takes off your own.",
        ],
      },
      {
        title: "Suspensions",
        kind: "bullets",
        items: [
          "⛔ Anyone suspended for a game you're on shows under it on My Games and on the scoresheet. They can't play or coach it.",
        ],
      },
    ],
  },
];
