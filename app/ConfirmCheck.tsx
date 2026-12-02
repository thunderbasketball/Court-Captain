import type { CheckTone } from "@/lib/game-confirm-tone";

const TONE: Record<CheckTone, { cls: string; label: string }> = {
  green: { cls: "bg-emerald-600 text-white", label: "confirmed their schedule" },
  yellow: { cls: "bg-amber-400 text-zinc-950", label: "hasn't confirmed yet" },
  red: { cls: "bg-red-600 text-white", label: "still hasn't confirmed (Game Day is close)" },
};

// The check beside a team on a published game: green once its coaches confirmed it, yellow from Thursday morning and red
// from Friday morning while they haven't (lib/game-confirm-tone). Nothing before then.
export default function ConfirmCheck({ tone, team }: { tone: CheckTone | null; team?: string }) {
  if (!tone) return null;
  const t = TONE[tone];
  const label = `${team ?? "This team"} ${t.label}`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`ml-1 inline-flex size-4 shrink-0 items-center justify-center rounded-full align-[-2px] text-[10px] leading-none font-bold ${t.cls}`}
    >
      ✓
    </span>
  );
}
