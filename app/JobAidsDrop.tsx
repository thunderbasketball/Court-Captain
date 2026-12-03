"use client";

import { useEffect, useState, useTransition } from "react";
import type { JobAidNeed } from "@/lib/job-aids";
import HeaderDrop from "./HeaderDrop";
import JobAids from "./JobAids";
import { loadJobAidGroups } from "./job-aids-actions";

// 🧰 Job Aids beside your name in the header: every how-to for your roles, grouped by role, opened right under the
// header (read only when tapped, so pages stay fast).
export default function JobAidsDrop() {
  return (
    <HeaderDrop
      label={<span className="text-xs font-semibold">🧰 Job Aids</span>}
      ariaLabel="Job Aids"
      title="Job Aids"
      className="shrink-0 rounded-full px-2.5 py-1 text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10"
    >
      {() => <Loader />}
    </HeaderDrop>
  );
}

function Loader() {
  const [needs, setNeeds] = useState<JobAidNeed[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  useEffect(() => {
    start(async () => {
      const r = await loadJobAidGroups().catch(() => null);
      if (r?.ok) setNeeds(r.needs);
      else setError(r?.message ?? "Job Aids didn't load. Please try again.");
    });
  }, []);
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!needs) return <p className="text-sm text-zinc-500">Loading…</p>;
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">🧰 Job Aids</h2>
      {needs.length ? <JobAids needs={needs} /> : <p className="text-sm text-zinc-500">No job aids for your roles yet.</p>}
    </div>
  );
}
