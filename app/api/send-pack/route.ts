import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { publicReason } from "@/lib/errors";
import { guard } from "@/lib/guard";
import { fillPack, giveBack, markPackSent, packChoices, packFilterOf } from "@/lib/send-pack";
import { sameOrigin } from "@/lib/same-origin";
import { displayName } from "@/lib/display-name";

// GET: the choices for "Fill my pack" (kinds of business, cities, packages, sample or not) with Send next's counts.
// The send pack on the Clock home. POST {action: "fill", filter?}: take leads from Send next, the ones that fit, until the
// person holds ten. POST {action: "sent", id}: mark one of their pack's leads sent as them, then top the pack up.
// POST {action: "back", id} or {action: "back", all: true}: give one or all of their pack's leads back to Send next.
export async function GET() {
  const g = await guard("queue.work");
  if ("res" in g) return g.res;
  try {
    return NextResponse.json({ ok: true, ...(await packChoices(await db(), g.who.tenantId)) }, { headers: { "cache-control": "private, no-store" } });
  } catch (err) {
    return NextResponse.json({ ok: false, error: publicReason(err, "send-pack") }, { status: 500 });
  }
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  const g = await guard("queue.work");
  if ("res" in g) return g.res;
  const b = (await req.json().catch(() => null)) as { action?: unknown; id?: unknown; all?: unknown; filter?: unknown } | null;
  try {
    const d = await db();
    if (b?.action === "fill") return NextResponse.json({ ok: true, added: await fillPack(d, g.who.tenantId, g.who.userId, packFilterOf(b.filter)) });
    if (b?.action === "sent" && typeof b.id === "string" && /^[0-9a-f-]{36}$/i.test(b.id)) {
      const r = await markPackSent(d, g.who.tenantId, b.id, { userId: g.who.userId, name: displayName(g.who.name, g.who.email) });
      return NextResponse.json(r, { status: r.ok ? 200 : 409 });
    }
    if (b?.action === "back" && ((typeof b.id === "string" && /^[0-9a-f-]{36}$/i.test(b.id)) || b.all === true)) {
      const n = await giveBack(d, g.who.tenantId, g.who.userId, b.all === true ? "all" : [b.id as string]);
      return NextResponse.json({ ok: true, back: n });
    }
    return NextResponse.json({ ok: false, error: 'send {action: "fill"}, {action: "sent", id} or {action: "back", id | all: true}' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ ok: false, error: publicReason(err, "send-pack") }, { status: 500 });
  }
}
