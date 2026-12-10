import { JOB_AIDS, JOB_AID_GROUPS, type JobAid, type JobAidNeed, type JobAidSection } from "@/lib/job-aids";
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

function Aid({ a }: { a: JobAid }) {
  return (
    <SubCard title={a.title}>
      <div className="space-y-3">
        <p className="text-sm">{a.intro}</p>
        {a.sections.map((s) => (
          <Section key={s.title} s={s} />
        ))}
      </div>
    </SubCard>
  );
}

// The Job Aids for the roles a person holds (🧰 Job Aids in the header): only aids for those roles, a card per group
// (Coaches, Hosting sites), each aid a card inside it that opens in place. With one group, its aids are listed straight away.
export default function JobAids({ needs }: { needs: JobAidNeed[] }) {
  const mine = JOB_AIDS.filter((a) => a.need.some((n) => n === "everyone" || needs.includes(n))); // "everyone": every signed-in person
  const list = JOB_AID_GROUPS.map((g) => ({ ...g, aids: mine.filter((a) => a.who === g.key) })).filter((g) => g.aids.length);
  if (list.length === 1)
    return (
      <div className="space-y-2">
        <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">{list[0].title}</p>
        {list[0].aids.map((a) => (
          <Aid key={a.key} a={a} />
        ))}
      </div>
    );
  return (
    <div className="space-y-2">
      {list.map((g) => (
        <SubCard key={g.key} title={g.title} count={g.aids.length}>
          <div className="space-y-2">
            {g.aids.map((a) => (
              <Aid key={a.key} a={a} />
            ))}
          </div>
        </SubCard>
      ))}
    </div>
  );
}
