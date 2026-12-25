// Uniform choices and checks shared by the server rules and the Uniforms screen (no database code here).
export const SIZES = ["YXS", "YS", "YM", "YL", "YXL", "AXS", "AS", "AM", "AL", "AXL"] as const;

export type UniformRow = {
  registrantId: string;
  firstName: string;
  lastName: string;
  grade: string;
  ordered: boolean; // needs a uniform: ordered at registration, or a coach said so
  registered: boolean; // the family ordered one at registration (TeamSnap)
  neededBy: string | null; // the coach who said they need one (when they didn't order at registration)
  addedBy: string | null; // the Director who added it to the TeamSnap order
  late: boolean; // ✱ added after registration: their coach ticked Needs a uniform, or the Uniform Fee was added to a NO
  askedSize: string | null; // what the parent asked for at registration
  askedNumber: string | null;
  number: string | null;
  size: string | null;
  updatedBy: string | null;
  updatedAt: Date | null;
  orderNo: string | null; // on this vendor order (not cancelled), as they are now
  locked: boolean; // they have their uniform: shown, not changed, until unlocked
  unlockedBy: string | null;
  lastOrderNo: string | null; // the newest vendor order they went in at all (Needs a uniform then asks for a new one)
  reorderBy: string | null; // ticked Needs a uniform after an order: a new one goes in the next order
  // Their newest vendor order in any Season, on any team (CourtUniforms, Dec 24), and whether it's before the organization's
  // New uniform design date (or they never ordered while there is one): they're asked to order the new design.
  everOrderNo: string | null;
  everOrderedOn: string | null; // YYYY-MM-DD, Eastern
  everNumber: string | null;
  everSize: string | null;
  newDesign: boolean;
  // A parent's answer in My family (CourtUniforms step 3): Needs a uniform? yes (with a size) or no, who and when.
  parentAnswer: "yes" | "no" | null;
  parentSize: string | null;
  parentNumber: string | null; // the number they asked for, and an alternate in case it's taken
  parentAlt: string | null;
  awaiting: boolean; // the parent's order is waiting for payment (CourtUniforms step 4): not ordered until paid
  askedParentBy: string | null; // a coach asked the parent to order one
  askedParentAt: Date | null;
  parentBy: string | null;
  parentAt: Date | null;
};

// Asked to order the new design, unless a new uniform is already on its way (Needs a uniform ticked, not sent yet).
export const needsNewDesign = (r: Pick<UniformRow, "newDesign" | "ordered" | "orderNo" | "reorderBy" | "lastOrderNo">) =>
  r.newDesign && !((r.ordered && !r.orderNo && !r.lastOrderNo) || r.reorderBy);

// A player is missing something until they have a number, and a size if they ordered a uniform.
export const isMissing = (r: Pick<UniformRow, "ordered" | "number" | "size">) => !r.number || (r.ordered && !r.size);

// Numbers used by more than one player on the team.
export const duplicateNumbers = (rows: Pick<UniformRow, "number">[]) => {
  const seen = new Map<string, number>();
  for (const r of rows) if (r.number) seen.set(r.number, (seen.get(r.number) ?? 0) + 1);
  return new Set([...seen].filter(([, n]) => n > 1).map(([num]) => num));
};

// The same for a plain list of numbers ("07" is "7"; "0" and "00" are different), lowest first.
export const dupNumbers = (numbers: (string | null | undefined)[]): string[] =>
  [...duplicateNumbers(numbers.map((n) => ({ number: n?.trim() ? (n.trim() === "00" ? "00" : /^\d+$/.test(n.trim()) ? String(Number(n)) : n.trim()) : null })))].sort(
    (a, b) => Number(a) - Number(b) || a.localeCompare(b),
  );
// Is this number one of them?
export const isDup = (n: string | null | undefined, dups: string[]) => !!n && dupNumbers([n, n]).some((x) => dups.includes(x));

// The last name as printed on a jersey: ALL CAPS, without a suffix (Jr, III…) or a "#11" someone typed in.
// Keeps the small prefix of names like McCrobey, MacDonald, DeShields, LaFleur: McCROBEY, MacDONALD, DeSHIELDS.
// "Mc" always stays (even if typed "MCCROBEY"); other prefixes only when the name was typed with the inner capital.
export function jerseyName(lastName: string): string {
  let name = lastName.trim().replace(/\s*#\s*\d+$/, "");
  for (let prev = ""; prev !== name;) {
    prev = name;
    name = name.replace(/[\s,]+(jr|sr|ii|iii|iv|v|2nd|3rd)\.?$/i, "").trim();
  }
  return name
    .split(/([\s'-]+)/)
    .map((part) => {
      const mc = /^mc(?=\p{L})/iu.exec(part);
      const prefix = mc ? "Mc" : /^\p{Lu}\p{Ll}{1,2}(?=\p{Lu})/u.exec(part)?.[0];
      return prefix ? prefix + part.slice(prefix.length).toUpperCase() : part.toUpperCase();
    })
    .join("");
}
