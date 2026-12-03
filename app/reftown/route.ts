import { currentUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { orgHasArea } from "@/lib/org-admin";
import { isOrgSlug } from "@/lib/orgs";
import { reftownFile } from "@/lib/reftown";

// ⬇ RefTown on Home's Game Days card (the League's own): a Game Day's games as an Excel file to upload to RefTown
// (lib/reftown.ts). The League's Schedulers, Directors of Events and Admins only, checked here.
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Log in first.", { status: 401 });
  const u = new URL(req.url);
  const org = u.searchParams.get("org") ?? "";
  const day = u.searchParams.get("day") ?? "";
  if (!isOrgSlug(org) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || isNaN(Date.parse(`${day}T12:00:00Z`))) return new Response("Not found", { status: 404 });
  if (!(await orgHasArea(db, user.coachId, org, "programs", "scheduling"))) return new Response("This export isn't available to you.", { status: 403 });
  // Rows taken out in the preview (game ids), left out of this file only.
  const skip = new Set((u.searchParams.get("skip") ?? "").split(",").filter((x) => /^\d{1,18}$/.test(x)).slice(0, 500));
  const f = await reftownFile(db, org, day, skip);
  return new Response(new Uint8Array(f.bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${f.name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
