import SubCard from "../../../SubCard";

// The uniform workflow, step by step: on each team's Uniforms card (coaches) and Home's Uniforms card (Directors).
const STEPS: { who: string; what: string }[] = [
  {
    who: "Parent registers",
    what: "Winter (registration): gave the size and the number they'd like, shown to the coach as “Parent asked”.",
  },
  {
    who: "Coach verifies",
    what: "The coach decides each player's number, and sets the size for those ordering (Use, or fix it). A player who already has a uniform locks 🔒 once their number is saved.",
  },
  {
    who: "Parent orders and pays",
    what: "In 👪 My family: the size, the number they'd like and an alternate, then the Uniform fee by card. It's ordered once paid (also re-orders: outgrown or lost). A coach taps Ask the parent to order to email them. The Director of Uniforms can record Cash, Check or Waive.",
  },
  {
    who: "Director orders",
    what: "Director of Programs emails the order to the vendor (order #20261121). Every player on it locks 🔒 and shows Ordered · #number.",
  },
  {
    who: "Fixing a mistake",
    what: "A team's Head or Assistant Coach, an Admin, the Director of Programs or an Owner taps Unlock. A changed player goes in the next order. A bad order can be cancelled; its players unlock.",
  },
];

export default function HowUniformsWork() {
  return (
    <SubCard title="How uniforms work">
      <ol className="space-y-3 px-4 py-3 text-sm">
        {STEPS.map((s, i) => (
          <li key={s.who} className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-thunder-blue text-xs font-bold text-white">
              {i + 1}
            </span>
            <span>
              <span className="block font-semibold">{s.who}</span>
              <span className="text-zinc-600 dark:text-zinc-400">{s.what}</span>
            </span>
          </li>
        ))}
      </ol>
    </SubCard>
  );
}
