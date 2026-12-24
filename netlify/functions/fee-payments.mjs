// Fee payments (lib/fee-charges.ts): every 15 minutes it asks the site to send payment reminders and charge any payment
// plan's payments due (from 9 AM Eastern; declined ones are retried 3, then 7 days later). Runs only on the published
// site, can't be started by a web address; the site checks the job key (JOB_KEY) before doing anything.
export default async function feePayments() {
  const site = process.env.URL; // the site's own address, set by Netlify
  const key = process.env.JOB_KEY;
  if (!site || !key) return console.warn("[fee payments] URL or JOB_KEY not set: nothing done");
  try {
    const r = await fetch(new URL("/api/jobs/fee-payments", site), {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "user-agent": "fee-payments" },
      signal: AbortSignal.timeout(25_000),
    });
    console.log(`[fee payments] ${r.status} ${await r.text()}`);
  } catch (e) {
    console.warn(`[fee payments] ${e instanceof Error ? e.message : e}`);
  }
}

export const config = { schedule: "*/15 * * * *" };
