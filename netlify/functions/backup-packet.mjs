// The Game Day backup packet (lib/backup-packet.ts): at midnight Eastern, Sunday night through Friday night (05:00 UTC,
// Monday to Saturday; 1 am in daylight time), it asks the site to email CourtCaptain's Owners the printable schedule,
// scoresheets and coach contacts for the week's Game Days. Runs only on the published site, can't be started by a web
// address; the site checks the job key (JOB_KEY) before doing anything.
export default async function backupPacket() {
  const site = process.env.URL; // the site's own address, set by Netlify
  const key = process.env.JOB_KEY;
  if (!site || !key) return console.warn("[backup packet] URL or JOB_KEY not set: nothing sent");
  try {
    const r = await fetch(new URL("/api/jobs/backup-packet", site), {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "user-agent": "backup-packet" },
      signal: AbortSignal.timeout(25_000),
    });
    console.log(`[backup packet] ${r.status} ${await r.text()}`);
  } catch (e) {
    console.warn(`[backup packet] ${e instanceof Error ? e.message : e}`);
  }
}

export const config = { schedule: "0 5 * * 1-6" };
