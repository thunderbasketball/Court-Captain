import { db } from "@/lib/db";

// An organization's public page photo (lib/public-photos.ts). Public, like its About card. A photo never changes (a new
// one gets a new id), so it can be cached for a long time.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) return new Response("Not found", { status: 404 });
  const r = await db.query<{ bytes: Buffer; type: string }>("select bytes, type from org_public_photos where id = $1", [id]);
  const row = r.rows[0];
  if (!row) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(row.bytes), {
    headers: {
      "Content-Type": row.type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
