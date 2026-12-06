// Weekly emails (lib/weekly-emails.ts): every 15 minutes it asks the site to send any League's weekly email whose day and
// time have come (each once a week). Runs only on the published site, can't be started by a web address; the site checks
// the job key (JOB_KEY) before doing anything.
export default async function weeklyEmails() {
  const site = process.env.URL; // the site's own address, set by Netlify
  const key = process.env.JOB_KEY;
  if (!site || !key) return console.warn("[weekly emails] URL or JOB_KEY not set: nothing sent");
  try {
    const r = await fetch(new URL("/api/jobs/weekly-emails", site), {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "user-agent": "weekly-emails" },
      signal: AbortSignal.timeout(25_000),
    });
    console.log(`[weekly emails] ${r.status} ${await r.text()}`);
  } catch (e) {
    console.warn(`[weekly emails] ${e instanceof Error ? e.message : e}`);
  }
}

export const config = { schedule: "*/15 * * * *" };
