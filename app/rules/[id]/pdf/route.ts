import { db } from "@/lib/db";
import { orgInfo } from "@/lib/org-registry";
import { readRules } from "@/lib/rules-doc";
import { rulesPdf } from "@/lib/rules-pdf";

// A League's rules as a PDF (lib/rules-pdf), no login like the rules page: phones open it in their own viewer, where
// Share → Print works in any app (Earl, Dec 11). ?download=1 saves it as a file instead (⬇ Download, Dec 16).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await readRules(db, id);
  if (!r) return new Response("Not found", { status: 404 });
  const o = await orgInfo(db, r.org);
  const updated = r.updatedAt
    ? new Date(r.updatedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" })
    : null;
  const pdf = await rulesPdf({ org: o?.name ?? null, name: r.name, updated, sections: r.sections });
  const file = `${r.name} rules.pdf`.replace(/[^\w .,()-]/g, "_");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${new URL(req.url).searchParams.get("download") === "1" ? "attachment" : "inline"}; filename="${file}"`,
      "Cache-Control": "private, max-age=60",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
