// A gym's note on a game there (lib/gym-notes.ts): 1 or 2 bullet points its Facilities managers posted, while it lasts.
export default function GymNote({ note, className = "" }: { note: string[] | null | undefined; className?: string }) {
  if (!note?.length) return null;
  return (
    <span className={`mt-0.5 block rounded-md bg-amber-50 px-2 py-1 text-xs font-normal text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30 ${className}`}>
      <span className="font-semibold">📌 Gym note</span>
      {note.map((b, i) => (
        <span key={i} className="block">
          • {b}
        </span>
      ))}
    </span>
  );
}
