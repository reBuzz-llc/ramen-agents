import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { publicReason } from "@/lib/errors";
import { guard } from "@/lib/guard";
import { markNoticesRead, noticesOf } from "@/lib/notifications";
import { sameOrigin } from "@/lib/same-origin";

// The signed-in person's own notices (the bell). GET: {items, unread}. POST {ids}: those are read. Everyone may
// (clock.own is everyone's), each only their own; an agent key reaches no route here.
const headers = { "Cache-Control": "no-store" };
export async function GET() {
  const g = await guard("clock.own");
  if ("res" in g) return g.res;
  try {
    return NextResponse.json(await noticesOf(await db(), g.who.tenantId, g.who.userId), { headers });
  } catch (err) {
    return NextResponse.json({ error: publicReason(err, "notifications") }, { status: 500, headers });
  }
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  const g = await guard("clock.own");
  if ("res" in g) return g.res;
  const b = (await req.json().catch(() => null)) as { ids?: unknown } | null;
  if (!Array.isArray(b?.ids) || !b.ids.every((i) => typeof i === "string")) return NextResponse.json({ ok: false, error: "send {ids}" }, { status: 400 });
  try {
    await markNoticesRead(await db(), g.who.tenantId, g.who.userId, b.ids as string[]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ ok: false, error: publicReason(err, "notifications") }, { status: 500 });
  }
}
