// A person's notices under the bell (table notifications): what happened that is theirs to know. Nothing is emailed or
// pushed, and no agent key reaches them. A notice is made under a key naming what it is about: making it again under that key
// updates it and, when its words changed, makes it unread again, so nobody is told twice. A failure here never fails the
// action it follows.
import { and, desc, eq, inArray, isNull, like, lt, sql } from "drizzle-orm";
import type { Db } from "./db";
import { notifications, users } from "./db/schema";

export const SHOWN = 20;
export const KEPT_DAYS = 90;
export type NoticeKind = "feedback" | "todo" | "todo_done" | "sample";
export type Notice = { id: string; kind: string; title: string; text: string; link: string | null; at: string; read: boolean };
export type NewNotice = { userId: string; kind: NoticeKind; title: string; text: string; link?: string | null; key: string };

/** A link a notice may carry: an address on this site. */
const ownLink = (l: string | null | undefined) => (typeof l === "string" && /^\/(?!\/)/.test(l) ? l : null);

/** Make or update notices, one per person and key, for active people of this company only. Never throws. */
export async function notify(db: Db, tenantId: string, list: NewNotice[], now = new Date()): Promise<number> {
  if (!list.length) return 0;
  try {
    const active = new Set((await db.select({ id: users.id }).from(users).where(and(eq(users.tenantId, tenantId), eq(users.active, true), inArray(users.id, [...new Set(list.map((n) => n.userId))])))).map((u) => u.id));
    let n = 0;
    for (const x of list) {
      if (!active.has(x.userId)) continue;
      const v = { kind: x.kind, title: x.title.slice(0, 200), text: x.text.slice(0, 4000), link: ownLink(x.link) };
      await db
        .insert(notifications)
        .values({ tenantId, userId: x.userId, key: x.key, ...v, createdAt: now })
        .onConflictDoUpdate({
          target: [notifications.userId, notifications.key],
          set: { ...v, createdAt: now, readAt: sql`case when ${notifications.title} is distinct from excluded.title or ${notifications.text} is distinct from excluded.text then null else ${notifications.readAt} end` },
          setWhere: sql`${notifications.title} is distinct from excluded.title or ${notifications.text} is distinct from excluded.text or ${notifications.link} is distinct from excluded.link`,
        });
      n++;
    }
    await db.delete(notifications).where(and(eq(notifications.tenantId, tenantId), lt(notifications.createdAt, new Date(now.getTime() - KEPT_DAYS * 86_400_000))));
    return n;
  } catch (err) {
    console.error("[notifications.make]", (err as { code?: string })?.code ?? "error"); // the code only: the words are a person's
    return 0;
  }
}

/** Take back a notice nobody has read yet (by its key, or every key that starts with a prefix ending in "*"). */
export async function takeBack(db: Db, tenantId: string, keys: string[]): Promise<number> {
  let n = 0;
  for (const k of keys) {
    const gone = await db.delete(notifications).where(and(eq(notifications.tenantId, tenantId), isNull(notifications.readAt), k.endsWith("*") ? like(notifications.key, `${k.slice(0, -1).replace(/[%_\\]/g, "\\$&")}%`) : eq(notifications.key, k))).returning();
    n += gone.length;
  }
  return n;
}

/** A person's newest notices, and how many of theirs are unread. */
export async function noticesOf(db: Db, tenantId: string, userId: string): Promise<{ items: Notice[]; unread: number }> {
  const where = and(eq(notifications.tenantId, tenantId), eq(notifications.userId, userId));
  const [rows, [c]] = await Promise.all([
    db.select().from(notifications).where(where).orderBy(desc(notifications.createdAt)).limit(SHOWN),
    db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(where, isNull(notifications.readAt))),
  ]);
  return { items: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, text: r.text, link: ownLink(r.link), at: r.createdAt.toISOString(), read: !!r.readAt })), unread: c?.n ?? 0 };
}

export async function unreadCount(db: Db, tenantId: string, userId: string): Promise<number> {
  const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.tenantId, tenantId), eq(notifications.userId, userId), isNull(notifications.readAt)));
  return c?.n ?? 0;
}

/** Mark these notices read, the person's own only. */
export async function markNoticesRead(db: Db, tenantId: string, userId: string, ids: string[], now = new Date()): Promise<void> {
  const good = ids.filter((i) => /^[0-9a-f-]{36}$/i.test(i)).slice(0, SHOWN);
  if (!good.length) return;
  await db.update(notifications).set({ readAt: now }).where(and(eq(notifications.tenantId, tenantId), eq(notifications.userId, userId), inArray(notifications.id, good), isNull(notifications.readAt)));
}
