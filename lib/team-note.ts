// The team note: one short message a day from the team's lead agent, shown as a quiet card on the Clock page on its own day
// only. The Validator checks its words and PUTs it (PUT /v1/lists/team-note, the board:validate key); Peek checks its shape.
// The newest one only, kept in lead_lists. It is not the team notice (lib/team-notice.ts): nobody is told, nothing is ticked.
import { and, eq } from "drizzle-orm";
import type { Db } from "./db";
import { leadLists } from "./db/schema";
import { isDay } from "./periods";
import { listData } from "./row-cache";
import { dayIn } from "./send-goals";

export const LIST = "team-note";
export const NOTE_MAX = 600;
const AHEAD = 5 * 60_000;
export type TeamNote = { day: string; text: string; at: string };
export type NoteAnswer = { ok: true; day: string; replaced: boolean; removed?: true } | { ok: false; status: 400 | 409 | 413; code: string; message: string };
const no = (status: 400 | 409 | 413, code: string, message: string): NoteAnswer => ({ ok: false, status, code, message });

const read = (data: Record<string, unknown> | null | undefined): TeamNote | null =>
  data && typeof data.day === "string" && typeof data.text === "string" && typeof data.at === "string" ? { day: data.day, text: data.text, at: data.at } : null;

/** Keep today's note in place of any other. An empty text takes the card off. One written before the one kept for that
 *  day is refused, so two tries cannot swap order (a removal counts as the day's newest too). */
export async function putTeamNote(d: Db, tenantId: string, b: Record<string, unknown>, tz: string | null | undefined, by: string, now = new Date()): Promise<NoteAnswer> {
  if (!isDay(b.day) || typeof b.text !== "string" || typeof b.at !== "string") return no(400, "bad_request", "send the note: {day: YYYY-MM-DD, text, at: a time with its zone}");
  const at = /\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$/i.test(b.at) ? Date.parse(b.at) : NaN;
  if (Number.isNaN(at)) return no(400, "bad_request", "at is an ISO time with its zone");
  if (at > now.getTime() + AHEAD) return no(400, "bad_request", "at is in the future");
  const day = b.day;
  if (day !== dayIn(now, tz)) return no(400, "not_today", `the note is for ${day}; today is ${dayIn(now, tz)}`);
  const text = b.text.replace(/\r\n?/g, "\n").trim();
  if (text.length > NOTE_MAX) return no(413, "too_large", `the note is ${text.length} characters: at most ${NOTE_MAX}`);
  const note: TeamNote = { day, text, at: new Date(at).toISOString() };
  return d.transaction(async (tx) => {
    const where = and(eq(leadLists.tenantId, tenantId), eq(leadLists.name, LIST));
    await tx.insert(leadLists).values({ tenantId, name: LIST, data: {}, updatedBy: by }).onConflictDoNothing();
    const [x] = await tx.select({ data: leadLists.data }).from(leadLists).where(where).for("update");
    const was = read(x?.data);
    if (was && was.day === day && Date.parse(was.at) > at) return no(409, "older", "a newer note is kept for that day");
    await tx.update(leadLists).set({ data: note, updatedAt: now, updatedBy: by }).where(where);
    const replaced = !!was?.text && was.day === day;
    return text ? { ok: true as const, day, replaced } : { ok: true as const, day, replaced, removed: true as const };
  });
}

/** Today's note, or null. */
export async function teamNote(d: Db, tenantId: string, tz: string | null | undefined, now = new Date()): Promise<TeamNote | null> {
  const n = read(await listData(d, tenantId, LIST));
  return n && n.text && n.day === dayIn(now, tz) ? n : null;
}
