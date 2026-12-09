// A gym's note under its name in a schedule (e.g. "Coaches bring their own basketballs"); none: nothing.
export default function GymNote({
  note,
  className = "",
}: {
  note: string[] | null | undefined;
  className?: string;
}) {
  if (!note?.length) return null;
  return (
    <div
      className={`rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-400/30 ${className}`}
    >
      <p className="font-bold">📌 Gym note</p>
      <ul className="mt-0.5 list-disc pl-4">
        {note.map((n, i) => (
          <li key={i}>{n}</li>
        ))}
      </ul>
    </div>
  );
}
