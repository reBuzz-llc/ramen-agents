import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { displayName } from "@/lib/display-name";
import { publicReason } from "@/lib/errors";
import { guard } from "@/lib/guard";
import { sameOrigin } from "@/lib/same-origin";
import { pickSampleFollowUp, sampleOffer } from "@/lib/sample-followups";

// GET: the three follow-up texts for this lead's live sample, filled for the lead, when the signed-in person may pick one
// (they messaged the lead, or they are an owner or manager); else {ok: false, why}. POST {pick: "A" | "B" | "C"}: write it
// into the lead's next follow-up step as them, due now (lib/sample-followups.ts). Nothing is sent.
const UUID = /^[0-9a-f-]{36}$/i;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guard("queue.work");
  if ("res" in g) return g.res;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ ok: false, why: "No such lead." }, { status: 404 });
  try {
    return NextResponse.json(await sampleOffer(await db(), g.who.tenantId, id, { userId: g.who.userId, role: g.who.role }), { headers: { "cache-control": "private, no-store" } });
  } catch (err) {
    return NextResponse.json({ ok: false, why: publicReason(err, "sample-followup") }, { status: 500 });
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false, why: "forbidden" }, { status: 403 });
  const g = await guard("queue.work");
  if ("res" in g) return g.res;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ ok: false, why: "No such lead." }, { status: 404 });
  const b = (await req.json().catch(() => null)) as { pick?: unknown } | null;
  try {
    const r = await pickSampleFollowUp(await db(), g.who.tenantId, id, { userId: g.who.userId, name: displayName(g.who.name, g.who.email), role: g.who.role }, b?.pick);
    return NextResponse.json(r, { status: r.ok ? 200 : 409 });
  } catch (err) {
    return NextResponse.json({ ok: false, why: publicReason(err, "sample-followup") }, { status: 500 });
  }
}
