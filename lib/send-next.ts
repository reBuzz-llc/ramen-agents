// The Leads page's Send next tab: the leads to email next, best first. Its source, in order:
// 1. the list the Validator pushed (PUT /v1/lists/send-next with its key; kept in lead_lists as sent);
// 2. on this Mac, the Validator's file itself (SEND_NEXT_FILE, e.g. the fleet's shared-state/send-next.json);
// With neither there is nothing to send, and the page says so (no fallback to a plain read of the board).
// The list names leads by Notion page id (the board's old handle) or by Peek id; a name the board does not hold is
// counted, not shown. "Held" leads (the Validator's reasons) are listed under it.
import { readFile } from "node:fs/promises";
import { withFirstLink } from "./lead-sends";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./db";
import { claims, leadLists, leads, users } from "./db/schema";
import { listData } from "./row-cache";
import { lastSendSql, otherChannel, WAIT_DAYS } from "./cross-channel";
import { heldIds } from "./held-drafts";
import { attachmentNames } from "./lead-queue";

export type SendNextRow = {
  id: string;
  business: string;
  contact: string | null;
  role: string | null;
  email: string | null;
  whatsapp: string | null;
  score: number | null;
  pkg: string | null;
  draft: string | null;
  /** The sample site the team made: Copy draft ends with it. */
  sample: string | null;
  /** This lead has a sample, and its link goes after a reply. */
  sampleHeld?: boolean;
  emailStatus: string | null;
  note: string;
  takenBy: { userId: string; name: string } | null;
  /** The files attached for this lead's email: the paperclip count, and "Attachments: …" on a copied draft. */
  attachments: string[];
};
export type SendNext = { source: "validator" | "file" | "none"; generatedAt: string | null; rows: SendNextRow[]; held: { business: string; reason: string }[]; missing: number };

type Item = { id?: unknown; notion_page_id?: unknown; note?: unknown; reason?: unknown; name?: unknown };
const idOf = (x: Item) => String(x.id ?? "").replace(/-/g, "").toLowerCase();
/** A list item that names its lead only by the old Notion page id (dropped): the PUT refuses the list. */
export const notionOnly = (x: unknown) => !!x && typeof x === "object" && !(x as Item).id && typeof (x as Item).notion_page_id === "string" && !!String((x as Item).notion_page_id).trim();
const isUuid = (s: string) => /^[0-9a-f]{32}$/.test(s);
const UUID_DASHED = (s: string) => `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;

/** Keep what a machine pushed, as it came (size checked by the route). */
export async function saveList(db: Db, tenantId: string, name: string, data: Record<string, unknown>, by: string) {
  await db
    .insert(leadLists)
    .values({ tenantId, name, data, updatedBy: by })
    .onConflictDoUpdate({ target: [leadLists.tenantId, leadLists.name], set: { data, updatedAt: new Date(), updatedBy: by } });
}

async function pushed(db: Db, tenantId: string): Promise<{ source: SendNext["source"]; data: Record<string, unknown> } | null> {
  // read in full only when it changed (lib/row-cache.ts)
  const data = await listData(db, tenantId, "send-next");
  if (data) return { source: "validator", data };
  const file = process.env.SEND_NEXT_FILE?.trim();
  if (!file) return null;
  try {
    return { source: "file", data: JSON.parse(await readFile(file.replace(/^~/, process.env.HOME ?? "~"), "utf8")) };
  } catch {
    return null;
  }
}

const columns = {
  id: leads.id,
  business: leads.business,
  contact: leads.contactPerson,
  role: leads.contactRole,
  email: leads.businessEmail,
  whatsapp: leads.whatsapp,
  score: leads.leadScore,
  pkg: leads.package,
  draft: leads.draftEmail,
  sample: leads.sampleUrl,
  emailStatus: leads.emailStatus,
  whatsappStatus: leads.whatsappStatus,
  result: leads.result,
  lastSend: lastSendSql,
  takenId: claims.userId,
  takenName: sql<string | null>`coalesce(nullif(trim(${users.name}), ''), split_part(${users.email}, '@', 1))`,
};

export async function sendNext(db: Db, tenantId: string): Promise<SendNext> {
  const s = await sendNextRows(db, tenantId);
  if (!s.rows.length) return s;
  const names = await attachmentNames(db, tenantId, s.rows.map((r) => r.id));
  for (const r of s.rows) r.attachments = names.get(r.id) ?? [];
  return { ...s, rows: await withFirstLink(db, tenantId, "email", s.rows) };
}

async function sendNextRows(db: Db, tenantId: string): Promise<SendNext> {
  const list = await pushed(db, tenantId);
  const base = () =>
    db
      .select(columns)
      .from(leads)
      .leftJoin(claims, and(eq(claims.tenantId, leads.tenantId), eq(claims.pageId, sql`${leads.id}::text`)))
      .leftJoin(users, eq(users.id, claims.userId));
  const shape = (r: Awaited<ReturnType<typeof base>>[number], note = ""): SendNextRow => ({
    id: r.id,
    business: r.business,
    contact: r.contact,
    role: r.role,
    email: r.email,
    whatsapp: r.whatsapp,
    score: r.score,
    pkg: r.pkg,
    draft: r.draft,
    sample: r.sample,
    emailStatus: r.emailStatus,
    note,
    takenBy: r.takenId ? { userId: r.takenId, name: r.takenName ?? "" } : null,
    attachments: [],
  });

  if (list) {
    const next = (Array.isArray(list.data.next) ? list.data.next : []) as Item[];
    const held = (Array.isArray(list.data.held) ? list.data.held : []) as Item[];
    const ids = next.map(idOf).filter(isUuid);
    const rows = ids.length
      ? await base().where(and(eq(leads.tenantId, tenantId), inArray(leads.id, ids.map(UUID_DASHED))))
      : [];
    const byKey = new Map<string, (typeof rows)[number]>();
    for (const r of rows) {
      byKey.set(r.id.replace(/-/g, ""), r);
    }
    // In the Validator's order; a lead marked sent since the list was made drops off, and one put on hold since
    // moves to Held with the reason, so Fill my pack cannot take it from a list made before the hold.
    const open = next
      .map((x) => ({ r: byKey.get(idOf(x)), note: String(x.note ?? "") }))
      .filter((x) => x.r && x.r.emailStatus !== "Email Sent")
      .map((x) => shape(x.r!, x.note));
    // a lead messaged on WhatsApp in the last days waits before an email, and says when it becomes free
    const waits = new Map<string, string>();
    for (const x of next) {
      const r = byKey.get(idOf(x));
      const o = r && otherChannel({ emailStatus: r.emailStatus, whatsappStatus: r.whatsappStatus, result: r.result, lastSend: r.lastSend, hasEmail: true, hasNumber: true });
      if (r && o?.channel === "email" && !o.free) waits.set(r.id, o.freeAt ? `WhatsApp message sent: free to email from ${o.freeAt.slice(0, 10)} (${WAIT_DAYS} days after the last send).` : "WhatsApp message sent on an unknown date: not free to email.");
    }
    const onHold = await heldIds(db, tenantId, open.map((r) => r.id), "email");
    const shown = open.filter((r) => !onHold.has(r.id) && !waits.has(r.id));
    return {
      source: list.source,
      generatedAt: typeof list.data.generated_at === "string" ? list.data.generated_at : null,
      rows: shown,
      held: [...open.filter((r) => onHold.has(r.id)).map((r) => ({ business: r.business, reason: onHold.get(r.id)! })), ...open.filter((r) => waits.has(r.id) && !onHold.has(r.id)).map((r) => ({ business: r.business, reason: waits.get(r.id)! })), ...held.map((h) => ({ business: String(h.name ?? h.id ?? ""), reason: String(h.reason ?? "") })).filter((h) => h.business)],
      missing: next.filter((x) => !byKey.has(idOf(x))).length,
    };
  }

  return { source: "none", generatedAt: null, rows: [], held: [], missing: 0 };
}

/** Send next as it was pushed: its lead ids in order, its own generated_at, and when it was pushed (null from the file). */
export async function sendNextSource(db: Db, tenantId: string): Promise<{ ids: string[]; generatedAt: string | null; pushedAt: Date | null } | null> {
  const list = await pushed(db, tenantId);
  if (!list) return null;
  const [l] = list.source === "validator" ? await db.select({ at: leadLists.updatedAt }).from(leadLists).where(and(eq(leadLists.tenantId, tenantId), eq(leadLists.name, "send-next"))) : [];
  const next = (Array.isArray(list.data.next) ? list.data.next : []) as Item[];
  return { ids: next.map(idOf).filter(isUuid).map(UUID_DASHED), generatedAt: typeof list.data.generated_at === "string" ? list.data.generated_at : null, pushedAt: l?.at ?? null };
}

/** The leads Send next names, best first, as Peek ids: the order other queues borrow. */
export async function sendNextOrder(db: Db, tenantId: string): Promise<string[]> {
  const list = await pushed(db, tenantId);
  const next = (Array.isArray(list?.data.next) ? list.data.next : []) as Item[];
  return next.map(idOf).filter(isUuid).map(UUID_DASHED);
}
