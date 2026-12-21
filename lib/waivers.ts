// Registration waivers (Earl, Dec 21: Spring registration step 1). Each player needs the player waivers (a parent signs
// them once for that player), and each parent needs their own parent waivers. On the tryout form the parent filling it in
// signs both with a checkbox each and their typed full name; a 2nd parent signs theirs in a pop-up when they log in
// (lib/waivers-due.ts). Who signed, when and which version are kept (tryout_waivers, 273). Changing a waiver's words
// means a new `version`: everyone signs again, and the old signatures stay on record with the old words.
// The CDC fact sheet is kept in the app (public/waivers; Earl, Dec 21), not TeamSnap's copy.
// Wording: Thunder's own (Earl, Dec 21: Medical Waiver, Player and Parent Expectations, CDC HEADS UP); the Photo and
// media release, Fees and refund policy and Communication consent are drafts until Earl approves them. Safe for the browser.
// link: a document to read with it (the CDC HEADS UP fact sheet).
export type Waiver = {
  key: string;
  kind: "player" | "parent";
  title: string;
  version: string;
  link?: { label: string; href: string };
  player?: boolean; // the player also types their own name (Player Expectations)
  text: (org: string) => string[];
};

const V = "2026-12-21";
export const WAIVERS: readonly Waiver[] = [
  {
    key: "liability",
    kind: "player",
    title: "Medical Waiver and Release of Liability",
    version: V,
    text: (org) => [
      `I, the undersigned parent/guardian of the minor participant (the “Athlete”), hereby give permission for the Athlete to participate in all ${org} activities, programs, and events. I certify that the Athlete is physically fit for full participation and accept full responsibility for notifying ${org} of any medical conditions or special needs.`,
      "I acknowledge that participation in athletic activities involves inherent risks, including but not limited to accidents, injuries, and medical emergencies. I knowingly and voluntarily assume all such risks, whether known or unknown.",
      `In the event of an emergency, I authorize ${org}, its coaches, staff, and volunteers to obtain medical treatment for the Athlete from licensed medical professionals and to provide or arrange transportation as needed. I understand that I am solely responsible for any medical expenses incurred.`,
      `I hereby release, waive, and hold harmless ${org}, its directors, officers, coaches, staff, volunteers, agents, and affiliates from any and all claims, demands, causes of action, or liability of any kind arising out of or related to the Athlete’s participation, except in cases of gross negligence or willful misconduct.`,
      `I further understand that ${org} is not responsible for the supervision or safety of the Athlete outside of official program activities, including any time the Athlete leaves the premises.`,
      "By typing my name in the signature field below, I confirm that I have read, understood, and agree to this Medical Waiver and Release of Liability. I understand that my typed name constitutes my legal signature and is binding to the same extent as my handwritten signature.",
    ],
  },
  {
    key: "media",
    kind: "player",
    title: "Photo and media release",
    version: V,
    text: (org) => [
      `I allow ${org} to take and use photos and videos of my player at tryouts, practices, games and events, on its website, app, social media and printed materials, without payment.`,
      `${org} will not post my player's address, phone number or email. I may ask in writing for a photo or video of my player to be taken down.`,
    ],
  },
  {
    key: "player-conduct",
    kind: "player",
    title: "Player Expectations",
    player: true,
    version: V,
    text: (org) => [
      "Players are expected to maintain a team-first attitude. Players should expect to learn and continue to build upon their fundamentals. Likewise, players will learn about the strategic basketball game, including offensive and defensive systems.",
      `1. I understand that I am representing ${org}, and I will always do my best to positively represent the organization and its values.`,
      "2. I will demonstrate good sportsmanship at all times, showing respect to teammates, opponents, coaches, referees, and parents.",
      "3. I will give maximum effort in practices and games, understanding that hard work is the foundation of improvement.",
      "4. I will not whine, complain, make excuses, or pout when things do not go my way; instead, I will stay positive and focus on the next play.",
      "5. I will be coachable, listen, and be open to instruction, correction, and feedback.",
      "6. I will be as enthusiastic about the success and accomplishments of my teammates as I am of my own.",
      "7. I will take responsibility for my actions on and off the court, knowing I represent my team at all times.",
      "8. I will come prepared for practices and games, with the right attitude, equipment, and focus.",
      `Acknowledgment: By typing my name in the box below, I acknowledge that I have read, understand, and agree to follow the ${org} Player Expectations.`,
    ],
  },
  {
    key: "concussion",
    kind: "player",
    title: "CDC HEADS UP Concussion Acknowledgment",
    version: V,
    link: {
      label: "CDC HEADS UP Fact Sheet for Parents (PDF)",
      href: "/waivers/cdc-heads-up-parents.pdf",
    },
    text: (org) => [
      "I have read and reviewed the CDC HEADS UP Fact Sheet for Parents of Youth Athletes with my child(ren). I understand the signs and symptoms of concussion and other serious brain injuries, and I have discussed with my child(ren) what to do if such an injury is suspected.",
      `I acknowledge that I am responsible for seeking appropriate medical care for my child(ren) if a concussion or other brain injury is suspected. I also understand that my child(ren) will not be permitted to return to play until they are cleared to do so by a licensed healthcare professional, in accordance with Tennessee and Georgia law and ${org} policy.`,
    ],
  },
  {
    key: "parent-conduct",
    kind: "parent",
    title: "Parent Expectations",
    version: V,
    text: (org) => [
      `1. I understand that I am representing ${org}, and I will always do my best to positively represent the organization and its values.`,
      "2. I promise to let the coaches coach and will not coach my child or child’s team from the sidelines during practices or games.",
      "3. I promise to let the referees officiate and will not yell at them or berate them before, during, or after games.",
      "4. I will not speak negatively about any coach or player but will positively encourage and support my child, their teammates, and their coaches.",
      "5. I will ensure my child arrives on time and prepared for practices and games.",
      "6. I will support my child in showing good sportsmanship in both winning and losing.",
      "7. I will communicate respectfully and directly with coaches if I have a concern.",
      `8. I will cheer for all ${org} players, not just my own child.`,
      "9. I will encourage my child to keep schoolwork a priority over basketball.",
      `10. I will follow all ${org} policies, rules, and facility guidelines.`,
      "By typing my full name in the box provided, I acknowledge that I have read, understand, and agree to the Parent Expectations listed above. I understand that my typed name serves as my signature of acknowledgment.",
    ],
  },
  {
    key: "fees",
    kind: "parent",
    title: "Fees and refund policy",
    version: V,
    text: (org) => [
      "Tryouts are free. Once my player is placed on a team, I owe that team's fee for the season.",
      "I may pay in full or on a payment plan; plan payments are charged to my saved card on their due dates.",
      `Refunds after my player is placed are at ${org}'s discretion. Fees are not refunded for a player removed under a code of conduct.`,
    ],
  },
  {
    key: "communication",
    kind: "parent",
    title: "Communication consent",
    version: V,
    text: (org) => [
      `I agree that ${org} may contact me by text message, email and app notification about my player's tryouts, team, schedule, fees and the program.`,
      "Message and data rates may apply. I may ask to stop texts at any time; important team and fee notices will still come by email.",
    ],
  },
];
export const PLAYER_WAIVERS = WAIVERS.filter((w) => w.kind === "player");
export const PARENT_WAIVERS = WAIVERS.filter((w) => w.kind === "parent");

// A parent's relationship to the player, on the tryout form (Earl, Dec 21).
export const PARENT_ROLES = [
  "Father",
  "Mother",
  "Step-Father",
  "Step-Mother",
  "Guardian",
] as const;
