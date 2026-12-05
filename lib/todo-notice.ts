// A to-do notice: a short message to one person, at the top of every page of theirs with a check box, until they tick it.
// Kept in the company's settings with who it is to and, once ticked, by whom and when. Set by scripts/team-todo.ts, never by
// an agent key; only the person it is to can tick it, and nobody else's pages show it.
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "./db";
import { users, type TenantSettings } from "./db/schema";
import { displayName } from "./display-name";
import { notify } from "./notifications";
import { LEAD_UUID, leadInAnyLink } from "./lead-link";
import { noticeFromFile, safeLink, TEAM_NOTICE_MAX } from "./team-notice";
import { updateSettings } from "./tenants";

export type TodoNotice = NonNullable<TenantSettings["todoNotices"]>[number];
/** Ticked ones kept on the record; open ones never drop off. */
export const DONE_KEPT = 50;

const listOf = (s: TenantSettings | null | undefined): TodoNotice[] => (Array.isArray(s?.todoNotices) ? s.todoNotices.filter((n) => n && typeof n.id === "string" && typeof n.text === "string" && typeof n.toUser === "string") : []);

/** The open to-dos for one person, oldest first, as they may be shown: plain text, the link only if it is safe. */
/** The lead a to-do is about: its own `lead`, else the one its link names; null when neither is a lead's id. */
export const todoLead = (n: { lead?: string; link?: string }): string | null => (typeof n.lead === "string" && LEAD_UUID.test(n.lead) ? n.lead.toLowerCase() : leadInAnyLink(n.link));

export function todosFor(settings: TenantSettings | null | undefined, userId: string): { id: string; text: string; link: string | null; lead: string | null }[] {
  return listOf(settings)
    .filter((n) => n.toUser === userId && !n.doneAt)
    .map((n) => ({ id: n.id, text: n.text.trim().slice(0, TEAM_NOTICE_MAX), link: safeLink(n.link), lead: todoLead(n) }));
}

/** For the owner: every to-do, the open ones first, then the ticked by when they were ticked. */
export function allTodos(settings: TenantSettings | null | undefined): TodoNotice[] {
  return [...listOf(settings)].sort((a, b) => Number(!!a.doneAt) - Number(!!b.doneAt) || (b.doneAt ?? b.setAt).localeCompare(a.doneAt ?? a.setAt));
}

/** A to-do file: "To: <name or email>" on one line, the rest as a notice file. */
export function todoFromFile(body: string): { to: string; text: string; link?: string; lead?: string } | { problem: string } {
  const all = body.replace(/\r\n?/g, "\n").split("\n");
  // "Lead: <id>" on one line: the to-do then carries an "Open lead" link that opens that lead over the page
  const leads = all.filter((l) => /^\s*lead:/i.test(l));
  const lead = leads[0]?.replace(/^\s*lead:\s*/i, "").trim().toLowerCase() ?? "";
  if (leads.length > 1 || (leads.length === 1 && !LEAD_UUID.test(lead))) return { problem: "one Lead: line at most, holding the lead's id" };
  const lines = all.filter((l) => !/^\s*lead:/i.test(l));
  const tos = lines.filter((l) => /^\s*to:/i.test(l));
  const to = tos[0]?.replace(/^\s*to:\s*/i, "").trim() ?? "";
  if (tos.length !== 1 || !to) return { problem: "say who it is for on one line: To: <name or email>" };
  const n = noticeFromFile(lines.filter((l) => !/^\s*to:/i.test(l)).join("\n"));
  return "problem" in n ? n : { to, ...n, ...(lead ? { lead } : {}) };
}

/** The one active person in the company under this email, full name or first name; null when there is none, or several. */
export async function personNamed(db: Db, tenantId: string, who: string): Promise<{ id: string; name: string } | null> {
  const k = who.trim().toLowerCase();
  const rows = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(and(eq(users.tenantId, tenantId), eq(users.active, true)));
  const hit = rows.filter((r) => r.email.toLowerCase() === k || (r.name ?? "").trim().toLowerCase() === k);
  const by = hit.length ? hit : rows.filter((r) => (r.name ?? "").trim().toLowerCase().split(/\s+/)[0] === k);
  return by.length === 1 ? { id: by[0].id, name: displayName(by[0].name ?? "", by[0].email) } : null;
}

export async function addTodo(db: Db, tenantId: string, n: { text: string; link?: string; lead?: string; toUser: string; toName: string }, now = new Date()): Promise<TodoNotice> {
  const t: TodoNotice = { id: randomUUID(), text: n.text, ...(n.link ? { link: n.link } : {}), ...(n.lead ? { lead: n.lead } : {}), toUser: n.toUser, toName: n.toName, setAt: now.toISOString() };
  await updateSettings(db, tenantId, (s) => {
    const all = [...listOf(s), t];
    const done = all.filter((x) => x.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!)).slice(0, DONE_KEPT);
    return { todoNotices: all.filter((x) => !x.doneAt || done.includes(x)) };
  });
  await notify(db, tenantId, [{ userId: n.toUser, kind: "todo", title: "A to-do for you", text: n.text, key: `todo:${t.id}` }], now);
  return t;
}

/** An open to-do gets the lead it is about (or loses it, with ""): false when there is no open to-do with that id, or the id is no lead's. */
export async function setTodoLead(db: Db, tenantId: string, id: string, lead: string): Promise<boolean> {
  const k = lead.trim().toLowerCase();
  if (k && !LEAD_UUID.test(k)) return false;
  let hit = false;
  await updateSettings(db, tenantId, (s) => ({
    todoNotices: listOf(s).map((n) => {
      if (n.id !== id || n.doneAt) return n;
      hit = true;
      const rest = { ...n };
      delete rest.lead;
      return k ? { ...rest, lead: k } : rest;
    }),
  }));
  return hit;
}

/** The person ticked their to-do: recorded with their name and the time. False when it is not theirs, or is gone or done. */
export async function tickTodo(db: Db, tenantId: string, id: string, who: { userId: string; name: string }, now = new Date()): Promise<boolean> {
  let ok = false;
  let done = "";
  await updateSettings(db, tenantId, (s) => {
    const list = listOf(s);
    ok = list.some((n) => n.id === id && n.toUser === who.userId && !n.doneAt);
    done = list.find((n) => n.id === id)?.text ?? "";
    return ok ? { todoNotices: list.map((n) => (n.id === id ? { ...n, doneAt: now.toISOString(), doneBy: who.name.slice(0, 80) } : n)) } : {};
  });
  if (ok) {
    const owners = await db.select({ id: users.id }).from(users).where(and(eq(users.tenantId, tenantId), eq(users.active, true), eq(users.role, "owner")));
    await notify(db, tenantId, owners.filter((o) => o.id !== who.userId).map((o) => ({ userId: o.id, kind: "todo_done" as const, title: `${who.name} ticked a to-do`, text: done, key: `todo-done:${id}`, link: "/settings/notice" })), now);
  }
  return ok;
}

/** Take a to-do off (its record goes with it). */
export async function clearTodo(db: Db, tenantId: string, id: string): Promise<boolean> {
  let had = false;
  await updateSettings(db, tenantId, (s) => {
    had = listOf(s).some((n) => n.id === id);
    return had ? { todoNotices: listOf(s).filter((n) => n.id !== id) } : {};
  });
  return had;
}
