// A game's date that pops on schedules (Earl, Dec 6): a solid badge, weekday over the date, blue while coming and gray
// once played.
const parts = (d: string) => {
  const x = new Date(`${d}T12:00:00Z`);
  return {
    weekday: x.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
    date: x.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
  };
};

export default function DateBadge({ date, past = false }: { date: string; past?: boolean }) {
  const p = parts(date);
  return (
    <span
      className={`inline-flex min-w-14 flex-col items-center rounded-md px-1.5 py-0.5 leading-tight ${past ? "bg-zinc-200 text-zinc-600 dark:bg-white/10 dark:text-zinc-300" : "bg-thunder-blue text-white"}`}
    >
      <span className="text-[10px] font-semibold tracking-wide uppercase">{p.weekday}</span>
      <span className="text-sm font-bold whitespace-nowrap">{p.date}</span>
    </span>
  );
}
