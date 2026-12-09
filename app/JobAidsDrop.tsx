"use client";

import { useEffect, useState, useTransition } from "react";
import type { JobAidNeed } from "@/lib/job-aids";
import HeaderDrop from "./HeaderDrop";
import JobAids from "./JobAids";
import { loadJobAidGroups } from "./job-aids-actions";

// 🧰 Job Aids beside your name in the header: every how-to for your roles, grouped by role, opened right under the
// header (read only when tapped, so pages stay fast). org: the organization whose page it is: only the aids that fit there,
// with All roles to see every one of theirs (Earl, Dec 6).
export default function JobAidsDrop({ org }: { org?: string }) {
  return (
    <HeaderDrop
      label={<span className="text-xs font-semibold">🧰 Job Aids</span>}
      ariaLabel="Job Aids"
      title="Job Aids"
      className="shrink-0 rounded-full px-2.5 py-1 text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10"
    >
      {() => <Loader org={org} />}
    </HeaderDrop>
  );
}

// Also the League page preview's 🧰 Job Aids card (no heading there: the card has its own).
export function Loader({ org, heading = true }: { org?: string; heading?: boolean }) {
  const [needs, setNeeds] = useState<JobAidNeed[] | null>(null);
  const [more, setMore] = useState(false); // they have aids for other roles than these
  const [allRoles, setAllRoles] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  useEffect(() => {
    start(async () => {
      const r = await loadJobAidGroups(allRoles ? undefined : org).catch(() => null);
      if (r?.ok) {
        setNeeds(r.needs);
        setMore(r.all > r.needs.length);
      } else setError(r?.message ?? "Job Aids didn't load. Please try again.");
    });
  }, [org, allRoles]);
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!needs) return <p className="text-sm text-zinc-500">Loading…</p>;
  return (
    <div className="space-y-3">
      {heading && <h2 className="text-lg font-semibold">🧰 Job Aids</h2>}
      {needs.length ? <JobAids needs={needs} /> : <p className="text-sm text-zinc-500">No job aids for your roles yet.</p>}
      {/* Only this organization's: All roles shows every one of theirs (Owners and Admins: every role's). */}
      {(more || allRoles) && org && (
        <button type="button" onClick={() => setAllRoles((a) => !a)} className="text-xs font-medium text-thunder-blue dark:text-blue-400">
          {allRoles ? "Just this organization's" : "All roles"}
        </button>
      )}
    </div>
  );
}
