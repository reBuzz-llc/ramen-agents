import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { failed, keyed } from "@/lib/board-api";
import { users } from "@/lib/db/schema";
import { goalsOf } from "@/lib/send-goals";
import { offBoardIds } from "@/lib/team-board";
import { settingsOf } from "@/lib/tenants";

// GET: the daily send limits the owner set, for the agents, so Peek is the one place they are kept.
// Any key that reads the board (scope board:read). Read-only. Answers
// {email, whatsapp, changedAt, senders, total, limitsChangedAt}: the default daily limit of first emails and of WhatsApp
// messages (5 and 3 when the owner never set them), when the default last changed (null: never), how many people send
// (the people on the Leaderboard: active, not an owner account, not switched off the team board), the sum of those
// senders' own daily limits (Settings → Rates; a blank box is the default), and when those were last saved (null: never).
// Counts only, never a name.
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
    const limitsAt = settings.sendGoals?.limitsChangedAt;
    const senders = people.filter((p) => !off.has(p.id));
    const own = senders.map((p) => goalsOf(settings, p.id));
    const total = { email: own.reduce((t, x) => t + x.email, 0), whatsapp: own.reduce((t, x) => t + x.whatsapp, 0) };
    return NextResponse.json({ email: g.email, whatsapp: g.whatsapp, changedAt: typeof at === "string" ? at : null, senders: senders.length, total, limitsChangedAt: typeof limitsAt === "string" ? limitsAt : null });
  } catch (err) {
    return failed(err, "v1.settings.send-goals");
  }
}
