import { GET as tracked } from "./[source]/route";

// The plain tracked link (Earl, Dec 25): /t/thunder (what tryout.thunderbball.org forwards to) counts as "website".
// /t/thunder/facebook etc. still count as their own word.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return tracked(req, { params: Promise.resolve({ id, source: "website" }) });
}
