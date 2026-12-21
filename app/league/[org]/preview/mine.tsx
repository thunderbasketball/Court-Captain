"use client";

// Preview A, driven by the visitor's teams (Earl, Dec 7): their own League teams when logged in (`mine`, from the server:
// coach, Team Manager, Team Parent or a player's parent) plus the teams this phone follows (☆). Sections put those first,
// open them and highlight their games; with none, the page is the same for everyone.
import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useFollowed } from "../../../FollowTeams";

// ids: the visitor's (own and followed); own: their own; lit: ids plus the teams of the organization whose page it is
// (Earl, Dec 9, the standard view: first and lit in every section, but not "Your team", Your next game or My teams).
type Mine = { ids: Set<string>; own: Set<string>; lit: Set<string> };
const Ctx = createContext<Mine>({ ids: new Set(), own: new Set(), lit: new Set() });

// `noFollows`: viewing as someone (View as): only their teams, not the ones this browser follows.
export function MineProvider({
  org,
  mine,
  club = [],
  noFollows = false,
  children,
}: {
  org: string;
  mine: string[];
  club?: string[]; // the teams of the organization whose page it is
  noFollows?: boolean;
  children: ReactNode;
}) {
  const followed = useFollowed(org);
  const value = useMemo(() => {
    const ids = new Set([...mine, ...(noFollows ? [] : followed)]);
    return { ids, own: new Set(mine), lit: new Set([...ids, ...club]) };
  }, [mine, followed, noFollows, club]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useMine = () => useContext(Ctx);
const has = (mine: Mine, ids: (string | null | undefined)[]) =>
  ids.some((x) => !!x && mine.lit.has(x));

// Items with the visitor's teams first (otherwise in order). `limit`: show that many (all of theirs at least), the rest
// under "All n <more>".
export function MineOrder({
  items,
  className,
  limit,
  more = "",
}: {
  items: { key: string; ids: (string | null)[]; node: ReactNode }[];
  className?: string;
  limit?: number;
  more?: string;
}) {
  const mine = useMine();
  const list = [
    ...items.filter((x) => has(mine, x.ids)),
    ...items.filter((x) => !has(mine, x.ids)),
  ];
  const shown = limit
    ? list.slice(
        0,
        Math.max(limit, list.filter((x) => has(mine, x.ids)).length),
      )
    : list;
  const rest = list.slice(shown.length);
  return (
    <>
      <div className={className}>
        {shown.map((x) => (
          <div key={x.key} className="contents">
            {x.node}
          </div>
        ))}
      </div>
      {rest.length > 0 && (
        <details className="group mt-2">
          <summary className="cursor-pointer list-none text-sm font-semibold text-thunder-blue dark:text-blue-400 [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">
              All {list.length} {more} ›
            </span>
            <span className="hidden group-open:inline">Fewer ‹</span>
          </summary>
          <div className={`mt-2 ${className ?? ""}`}>
            {rest.map((x) => (
              <div key={x.key} className="contents">
                {x.node}
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}

// A card that opens by itself when it holds one of the visitor's teams (a tap still opens or closes it).
export function MineDetails({
  ids,
  className,
  children,
  id,
}: {
  ids: (string | null)[];
  className?: string;
  children: ReactNode;
  id?: string;
}) {
  const on = has(useMine(), ids);
  return (
    <details
      id={id}
      key={on ? "mine" : "other"}
      open={on || undefined}
      className={`${className ?? ""} ${on ? "ring-2 ring-amber-400" : ""}`}
    >
      {children}
    </details>
  );
}

// A game or standings row: highlighted, with ⭐, when it's one of the visitor's teams.
export function MineMark({
  ids,
  children,
  className = "",
  as = "li",
}: {
  ids: (string | null)[];
  children: ReactNode;
  className?: string;
  as?: "li" | "tr" | "div";
}) {
  const on = has(useMine(), ids);
  const Tag = as;
  return (
    <Tag
      className={`${className} ${on ? "bg-amber-50 dark:bg-amber-500/10" : ""}`}
    >
      {children}
    </Tag>
  );
}

// ⭐ beside a team's name when it's one of the visitor's teams.
export function MineStar({ id }: { id: string | null }) {
  const mine = useMine();
  const on = !!id && mine.lit.has(id);
  return on ? <span aria-label={mine.ids.has(id) ? "Your team" : "Our team"}> ⭐</span> : null;
}

// "See it as" (D's header, logged in only; Earl, Dec 8): the roles the person holds here, plus Public. The pick changes
// whose teams the page treats as theirs: Owner/Admin all of them (and the admin links), Coach the teams they coach,
// Parent their children's teams, Public none (only the teams this phone follows). Only what the page shows; the server
// still checks every action.
export type ViewRole =
  "owner" | "admin" | "director" | "coach" | "parent" | "official" | "public";
export const ROLE_NAME: Record<ViewRole, string> = {
  owner: "Owner",
  admin: "Admin",
  director: "Director",
  coach: "Coach",
  parent: "Parent",
  official: "Official",
  public: "Public",
};
let picked: ViewRole | null = null;
const seen = new Set<() => void>();
const sub = (fn: () => void) => {
  seen.add(fn);
  return () => void seen.delete(fn);
};
export function pickRole(r: ViewRole) {
  picked = r;
  seen.forEach((f) => f());
}
// Another organization picked: the next page starts on its first role (no re-render now; the new page reads it).
export function forgetRole() {
  picked = null;
}
export function useViewRole(roles: ViewRole[]): ViewRole {
  const r = useSyncExternalStore(
    sub,
    () => picked,
    () => null,
  );
  return r && roles.includes(r) ? r : (roles[0] ?? "public");
}

export function RoleMineProvider({
  org,
  roles,
  byRole,
  club,
  noFollows = false,
  children,
}: {
  org: string;
  roles: ViewRole[];
  byRole: { coach: string[]; parent: string[] };
  club?: string[]; // the teams of the organization whose page it is (first and lit)
  noFollows?: boolean;
  children: ReactNode;
}) {
  const r = useViewRole(roles);
  const mine = useMemo(
    () =>
      r === "coach"
        ? byRole.coach
        : r === "parent"
          ? byRole.parent
          : r === "public"
            ? []
            : [...new Set([...byRole.coach, ...byRole.parent])],
    [r, byRole],
  );
  return (
    <MineProvider org={org} mine={mine} club={club} noFollows={noFollows}>
      {children}
    </MineProvider>
  );
}
