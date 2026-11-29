import { NextResponse } from "next/server";
import { decideProposal } from "@/lib/assets";
import { db } from "@/lib/db";
import { displayName } from "@/lib/display-name";
import { publicReason } from "@/lib/errors";
import { guard } from "@/lib/guard";
import { sameOrigin } from "@/lib/same-origin";

// POST {action: "apply" | "dismiss"}: a person's decision on an agent's proposed change to a package. Apply writes its
// fields as that person (Publish stays the Publish button's); dismiss clears it. Owner and managers.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  const g = await guard("assets.edit");
  if ("res" in g) return g.res;
  const b = (await req.json().catch(() => null)) as { action?: unknown } | null;
  if (b?.action !== "apply" && b?.action !== "dismiss") return NextResponse.json({ ok: false, error: "action is apply or dismiss" }, { status: 400 });
  try {
    const r = await decideProposal(await db(), g.who.tenantId, (await ctx.params).id, b.action === "apply", displayName(g.who.name, g.who.email));
    return r.ok ? NextResponse.json({ ok: true, package: r.package }) : NextResponse.json({ ok: false, error: r.message }, { status: r.status });
  } catch (err) {
    return NextResponse.json({ ok: false, error: publicReason(err, "assets.proposal") }, { status: 500 });
  }
}
