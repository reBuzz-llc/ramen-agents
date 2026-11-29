import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guard } from "@/lib/guard";
import { sameOrigin } from "@/lib/same-origin";
import { markSeen } from "@/lib/team-notice";

// Seen on the team notice (lib/team-notice.ts): the signed-in person's own, and only for the notice that is up now.
// Every person may (owner, managers, members: clock.own is everyone's); an agent key reaches no route here.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const g = await guard("clock.own");
  if ("res" in g) return g.res;
  const b = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof b?.id === "string" ? b.id : "";
  if (!(await markSeen(await db(), g.who.tenantId, g.who.userId, id, g.who.settings))) return NextResponse.json({ error: "that notice is not up any more" }, { status: 409 });
  return NextResponse.json({ ok: true });
}
