// A message never states what we have not done: a draft saying a website
// was created, with no approved sample, is off every send list until the Validator closes its OW27 note; so is a draft the
// Validator confirmed names another business, until it closes its note (no other note holds a row). FM11 holds the row off
// the email lists only, FM12 off the WhatsApp lists only; FM10 and OW27 hold both. The notes stay
// off the screens; the one line here is the reason the row cannot be sent. Nothing here changes a draft.
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Db } from "./db";
import { leadFlags } from "./db/schema";
import { failedChecks, heldByCheck, holdChecks } from "./draft-checks";
import { heldLine } from "./draft-checks-words";

export const HELD_LINE = "Held: this draft says a website was created and no sample is approved. Edit the sentence or ask the owner.";
export const HELD_OTHER_LINE = "Held: this draft names another business. Do not send.";
export const HELD_EMAIL_LINE = "Held: the email draft names another business. Do not send it.";
export const HELD_WHATSAPP_LINE = "Held: the WhatsApp draft names another business. Do not send it.";
export type HoldChannel = "email" | "whatsapp";
/** The notes that hold a row, on which channel's lists (both when none is named), and the line a person reads for each; a
 *  row with more than one shows the first here. */
const HOLDS: { rule: string; channel?: HoldChannel; line: string }[] = [
  { rule: "FM10", line: HELD_OTHER_LINE },
  { rule: "FM11", channel: "email", line: HELD_EMAIL_LINE },
  { rule: "FM12", channel: "whatsapp", line: HELD_WHATSAPP_LINE },
  { rule: "OW27", line: HELD_LINE },
];
const holdsOn = (channel: HoldChannel) => HOLDS.filter((h) => !h.channel || h.channel === channel);
export type HeldLead = { id: string; business: string; reason: string };

const openNote = (rules: string[]): SQL => sql`exists (select 1 from ${leadFlags} f where f.tenant_id = "leads"."tenant_id" and f.lead_id = "leads"."id" and f.rule in (${sql.join(rules.map((r) => sql`${r}`), sql`, `)}) and f.status = 'open')`;
const both = HOLDS.filter((h) => !h.channel).map((h) => h.rule);
/** For a query that reads "leads": the row is on hold for this channel's lists. */
export function isHeld(channel: HoldChannel): SQL {
  const note = openNote(holdsOn(channel).map((h) => h.rule));
  const check = heldByCheck(channel);
  return check ? sql`(${note} or ${check})` : note;
}
/** For a query that reads "leads": the row may be sent on this channel. */
export const notHeld = (channel: HoldChannel): SQL => sql`not ${isHeld(channel)}`;
/** For a query that reads "leads": no hold that covers both channels. */
export const notHeldOnBoth = sql`not ${openNote(both)}`;
/** For a query that reads "leads": the channels a note with a channel holds. */
export const heldChannels = sql<HoldChannel[]>`coalesce((select array_agg(case ${sql.join(HOLDS.filter((h) => h.channel).map((h) => sql`when f.rule = ${h.rule} then ${h.channel}::text`), sql` `)} end) from ${leadFlags} f where f.tenant_id = "leads"."tenant_id" and f.lead_id = "leads"."id" and f.rule in (${sql.join(HOLDS.filter((h) => h.channel).map((h) => sql`${h.rule}`), sql`, `)}) and f.status = 'open'), '{}')`;

/** Which of these leads are on hold for this channel, each with the line a person reads. */
export async function heldIds(db: Db, tenantId: string, ids: string[], channel: HoldChannel): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rules = holdsOn(channel);
  const rows = await db
    .select({ leadId: leadFlags.leadId, rule: leadFlags.rule })
    .from(leadFlags)
    .where(and(eq(leadFlags.tenantId, tenantId), inArray(leadFlags.leadId, ids), inArray(leadFlags.rule, rules.map((h) => h.rule)), eq(leadFlags.status, "open")));
  const of = (id: string) => rules.find((h) => rows.some((r) => r.leadId === id && r.rule === h.rule))?.line;
  const out = new Map(rows.map((r) => [r.leadId, of(r.leadId) ?? HELD_LINE]));
  // a failed check that holds, under the switch; another hold's line is shown first
  const on = new Set<string>(holdChecks());
  if (on.size) for (const [id, words] of await failedChecks(db, tenantId, ids, channel)) if (!out.has(id) && words.some((w) => on.has(w))) out.set(id, heldLine(words));
  return out;
}

/** Held rows with the line a person reads for each. */
export async function withReason(db: Db, tenantId: string, rows: { id: string; business: string }[], channel: HoldChannel): Promise<HeldLead[]> {
  const why = await heldIds(db, tenantId, rows.map((r) => r.id), channel);
  return rows.map((r) => ({ ...r, reason: why.get(r.id) ?? HELD_LINE }));
}
