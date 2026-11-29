import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { failed, keyed } from "@/lib/board-api";
import { users } from "@/lib/db/schema";
import { goalsOf } from "@/lib/send-goals";
import { offBoardIds } from "@/lib/team-board";
import { settingsOf } from "@/lib/tenants";

// GET: the daily send goals the owner set (Settings > Company), for the agents, so Peek is the one place they are kept.
// Any key that reads the board (scope board:read). Read-only. Answers
// {email, whatsapp, changedAt, senders}: each person's daily goal of first emails and of WhatsApp messages (5 and 3 when
// the owner never set them), when the owner last changed them (null: never), and how many people send: the people on
// This week's table (active, not an owner account, not switched off the team board). A count only, never a name.
export async function GET(req: Request) {
  const k = await keyed(req, "board:read");
  if ("res" in k) return k.res;
  try {
    const tenantId = k.key.tenantId;
    const [settings, people] = await Promise.all([
      settingsOf(k.d, tenantId),
      k.d.select({ id: users.id, role: users.role }).from(users).where(and(eq(users.tenantId, tenantId), eq(users.active, true))),
    ]);
    const off = offBoardIds(people, settings);
    const g = goalsOf(settings);
    const at = settings.sendGoals?.changedAt;
    return NextResponse.json({ email: g.email, whatsapp: g.whatsapp, changedAt: typeof at === "string" ? at : null, senders: people.filter((p) => !off.has(p.id)).length });
  } catch (err) {
    return failed(err, "v1.settings.send-goals");
  }
}
