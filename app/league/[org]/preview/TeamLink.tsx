"use client";

// A team's name anywhere on the preview: tapped, its team page opens on the page's sheet (TeamPage), in place;
// in layout D it opens right under the row the name is on (ArenaLayout).
const EVENT = "league:team";

type Detail = { id: string; from?: HTMLElement };
export function showTeamPage(id: string, from?: HTMLElement) {
  window.dispatchEvent(
    new CustomEvent<Detail>(EVENT, { detail: { id, from } }),
  );
}
// `from`: the name that was tapped, so a layout can open the team right under it.
export function onTeamPage(
  fn: (id: string, from?: HTMLElement) => void,
): () => void {
  const h = (e: Event) => {
    const d = (e as CustomEvent<Detail>).detail;
    fn(d.id, d.from);
  };
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

export default function TeamLink({
  id,
  name,
  className = "",
}: {
  id: string | null | undefined;
  name: string;
  className?: string;
}) {
  if (!id) return <span className={className}>{name}</span>;
  return (
    <button
      type="button"
      data-team={id}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        showTeamPage(id, e.currentTarget);
      }}
      className={`cursor-pointer text-left underline-offset-2 hover:underline focus-visible:underline ${className}`}
    >
      {name}
    </button>
  );
}
