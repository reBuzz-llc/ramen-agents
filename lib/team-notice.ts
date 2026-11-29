// The team notice: one short message from the owner, shown at the top of every page to each person (owner, managers,
// members; agents use keys and see no pages) until that person presses Seen. One notice at a time, kept in the company's
// settings; set or cleared by scripts/team-notice.ts, never by an agent key. Who has seen it, and when, is an
// acknowledgments row under the version "team:<id>", so a new notice (a new id) is seen afresh, and the sign-up notice's
// own rows (lib/notice.ts, always read by their exact version) are never touched.
import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "./db";
import { acknowledgments, tenants, users, type TenantSettings } from "./db/schema";
import { updateSettings } from "./tenants";

export type TeamNotice = { id: string; text: string; link?: string; setAt: string };

export const TEAM_NOTICE_MAX = 1000;
export const teamNoticeVersion = (id: string) => `team:${id}`;

/** The link, only when it is a plain https address; anything else (http, javascript:, a relative path) is not shown. */
export function safeLink(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" && !u.username && !u.password && u.hostname ? u.href : null;
  } catch {
    return null;
  }
}

/** A notice as it may be shown: plain text, trimmed, within the limit; the link only if safe. Null when there is none. */
export function shownNotice(settings: TenantSettings | null | undefined): { id: string; text: string; link: string | null } | null {
  const n = settings?.teamNotice;
  if (!n || typeof n.id !== "string" || typeof n.text !== "string" || !n.text.trim()) return null;
  return { id: n.id, text: n.text.trim().slice(0, TEAM_NOTICE_MAX), link: safeLink(n.link) };
}

/** A notice file: its text, and at most one line "Link: https://…" anywhere in it. Returns the problem, or the notice. */
export function noticeFromFile(body: string): { text: string; link?: string } | { problem: string } {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const linkLines = lines.filter((l) => /^\s*link:/i.test(l));
  if (linkLines.length > 1) return { problem: "one link at most: more than one line starts with Link:" };
  const rawLink = linkLines[0]?.replace(/^\s*link:\s*/i, "").trim() ?? "";
  const link = rawLink ? safeLink(rawLink) : null;
  if (rawLink && !link) return { problem: "the link must be a plain https address" };
  const text = lines
    .filter((l) => !/^\s*link:/i.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) return { problem: "the file has no text" };
  if (text.length > TEAM_NOTICE_MAX) return { problem: `the text is ${text.length} characters; keep it to ${TEAM_NOTICE_MAX}` };
  return link ? { text, link } : { text };
}

/** Put up a new notice (a new id: everyone sees it again) in place of any other. */
export async function setTeamNotice(d: Db, tenantId: string, n: { text: string; link?: string }, now = new Date()): Promise<TeamNotice> {
  const notice: TeamNotice = { id: randomUUID(), text: n.text, ...(n.link ? { link: n.link } : {}), setAt: now.toISOString() };
  await updateSettings(d, tenantId, () => ({ teamNotice: notice }));
  return notice;
}

/** Take the notice down. Who saw it stays recorded. */
export async function clearTeamNotice(d: Db, tenantId: string): Promise<boolean> {
  let had = false;
  await updateSettings(d, tenantId, (now) => {
    had = !!now.teamNotice;
    return { teamNotice: undefined };
  });
  return had;
}

/** For the top of the page, in ONE query: the company's notice, and whether this person has seen it. */
export async function noticeForPerson(d: Db, tenantId: string, userId: string): Promise<{ id: string; text: string; link: string | null } | null> {
  const [row] = await d
    .select({ settings: tenants.settings, seen: acknowledgments.id })
    .from(tenants)
    .leftJoin(
      acknowledgments,
      and(eq(acknowledgments.userId, userId), eq(acknowledgments.tenantId, tenants.id), eq(acknowledgments.noticeVersion, sql`'team:' || (${tenants.settings} -> 'teamNotice' ->> 'id')`)),
    )
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!row || row.seen) return null;
  return shownNotice(row.settings);
}

/** This person pressed Seen on the notice with this id. Only the current notice can be marked; false otherwise. */
export async function markSeen(d: Db, tenantId: string, userId: string, id: string, settings: TenantSettings): Promise<boolean> {
  const n = shownNotice(settings);
  if (!n || n.id !== id) return false;
  await d.insert(acknowledgments).values({ tenantId, userId, noticeVersion: teamNoticeVersion(id) }).onConflictDoNothing();
  return true;
}

/** For the owner: every active person in the company, with when they pressed Seen (null: not yet). Seen first, then by name. */
export async function seenBy(d: Db, tenantId: string, id: string): Promise<{ name: string; role: string; seenAt: Date | null }[]> {
  const rows = await d
    .select({ name: users.name, email: users.email, role: users.role, seenAt: acknowledgments.acknowledgedAt })
    .from(users)
    .leftJoin(acknowledgments, and(eq(acknowledgments.userId, users.id), eq(acknowledgments.noticeVersion, teamNoticeVersion(id))))
    .where(and(eq(users.tenantId, tenantId), eq(users.active, true)))
    .orderBy(asc(users.name));
  return rows
    .map((r) => ({ name: r.name || r.email, role: r.role, seenAt: r.seenAt }))
    .sort((a, b) => Number(!a.seenAt) - Number(!b.seenAt) || (a.seenAt && b.seenAt ? a.seenAt.getTime() - b.seenAt.getTime() : a.name.localeCompare(b.name)));
}
