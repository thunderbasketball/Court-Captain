import { JOB_AIDS, type JobAidSection } from "@/lib/job-aids";
import SubCard from "./SubCard";
import JobAidShot from "./JobAidShots";

function Section({ s }: { s: JobAidSection }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-sm font-semibold">{s.title}</h3>
      {s.lead && <p className="text-sm text-zinc-600 dark:text-zinc-300">{s.lead}</p>}
      {s.kind === "table" ? (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-xs text-zinc-500">
              <th className="py-1 pr-2 font-semibold">{s.head[0]}</th>
              <th className="py-1 font-semibold">{s.head[1]}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-white/5">
            {s.rows.map(([a, b]) => (
              <tr key={a} className="align-top">
                <td className="py-1.5 pr-2 font-medium">{a}</td>
                <td className="py-1.5">{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : s.kind === "steps" ? (
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          {s.items.map((x, i) => (
            <li key={x}>
              {x}
              {s.shots?.[i] && <JobAidShot shot={s.shots[i]} />}
            </li>
          ))}
        </ol>
      ) : (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {s.items.map((x, i) => (
            <li key={x}>
              {x}
              {s.shots?.[i] && <JobAidShot shot={s.shots[i]} />}
            </li>
          ))}
        </ul>
      )}
      {s.note && <p className="text-sm font-medium">{s.note}</p>}
    </section>
  );
}

// The team page's Job Aids (its 🧰 Job Aids button): each coach's how-to as a card that opens in place.
export default function JobAids() {
  const aids = JOB_AIDS.filter((a) => a.who === "coach");
  return (
    <div className="space-y-2">
      {aids.map((a) => (
        <SubCard key={a.key} title={a.title}>
          <div className="space-y-3">
            <p className="text-sm">{a.intro}</p>
            {a.sections.map((s) => (
              <Section key={s.title} s={s} />
            ))}
          </div>
        </SubCard>
      ))}
    </div>
  );
}

export const jobAidCount = () => JOB_AIDS.filter((a) => a.who === "coach").length;
