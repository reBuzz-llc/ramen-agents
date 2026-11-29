import { NextResponse } from "next/server";
import { setAside } from "@/lib/assets";
import { db } from "@/lib/db";
import { displayName } from "@/lib/display-name";
import { publicReason } from "@/lib/errors";
import { guard } from "@/lib/guard";
import { sameOrigin } from "@/lib/same-origin";

// POST {restore?: true}: set a package aside (off every list, nothing deleted), or put a set-aside one back as a draft.
// Owner and managers, on the Packages page; no key reaches it.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  const g = await guard("assets.edit");
  if ("res" in g) return g.res;
  const b = (await req.json().catch(() => null)) as { restore?: unknown } | null;
  const restore = b?.restore === true;
  try {
    const names = await setAside(await db(), g.who.tenantId, [(await ctx.params).id], displayName(g.who.name, g.who.email), restore);
    if (!names.length) return NextResponse.json({ ok: false, error: restore ? "no such set-aside package: reload the page" : "no such package, or it is set aside already: reload the page" }, { status: 404 });
    return NextResponse.json({ ok: true, name: names[0], restored: restore });
  } catch (err) {
    return NextResponse.json({ ok: false, error: publicReason(err, "assets.set-aside") }, { status: 500 });
  }
}
