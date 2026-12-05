import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { displayName } from "@/lib/display-name";
import { guard } from "@/lib/guard";
import { sameOrigin } from "@/lib/same-origin";
import { tickTodo } from "@/lib/todo-notice";

// The check box on a to-do notice (lib/todo-notice.ts): the signed-in person's own, not yet ticked. Every person may
// (clock.own is everyone's); an agent key reaches no route here.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const g = await guard("clock.own");
  if ("res" in g) return g.res;
  const b = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const name = displayName(g.who.name, g.who.email);
  const now = new Date();
  if (!(await tickTodo(await db(), g.who.tenantId, typeof b?.id === "string" ? b.id : "", { userId: g.who.userId, name }, now))) return NextResponse.json({ error: "that to-do is not open any more" }, { status: 409 });
  return NextResponse.json({ ok: true, by: name, at: now.toISOString() });
}
