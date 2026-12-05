// The Validator's quality note on a bot-written draft (rule OW32): "<channel>: fails <checks>", one per lead, the checks in a
// fixed list of words. A person sees it on the pack card and in the lead's panel; whether it also holds the row off that
// channel's send lists is the switch below. A draft a person wrote or edited last is never marked or held: that is decided
// here, when the note is read, whatever the note says.
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Db } from "./db";
import { leadCells, leadFlags } from "./db/schema";
import { CHECK_WORDS, checksIn, type CheckWord } from "./draft-checks-words";
import type { HoldChannel } from "./held-drafts";

export const CHECK_RULE = "OW32";
/** The checks that hold a row: all of them. PEEK_HOLD_CHECKS changes it: "" for none, or a comma list. */
export const DEFAULT_HOLD_CHECKS = "all";
export function holdChecks(): CheckWord[] {
  const raw = (process.env.PEEK_HOLD_CHECKS ?? DEFAULT_HOLD_CHECKS).trim();
  if (raw === "all") return [...CHECK_WORDS];
  return raw.split(",").map((w) => w.trim()).filter((w): w is CheckWord => (CHECK_WORDS as readonly string[]).includes(w));
}

const field = (channel: HoldChannel) => (channel === "email" ? "draft_email" : "draft_whatsapp");

/** For a query that reads "leads": the newest write of this channel's draft is not a person's. */
const notPersonLast = (channel: HoldChannel): SQL => sql`coalesce((select c.actor_kind from ${leadCells} c where c.lead_id = "leads"."id" and c."column" = ${field(channel)} and c.outcome = 'applied' order by c.id desc limit 1), '') <> 'person'`;
/** For a query that reads "leads": held on this channel by a quality note, under the switch. */
export function heldByCheck(channel: HoldChannel): SQL | null {
  const words = holdChecks();
  if (!words.length) return null;
  return sql`(exists (select 1 from ${leadFlags} f where f.tenant_id = "leads"."tenant_id" and f.lead_id = "leads"."id" and f.rule = ${CHECK_RULE} and f.status = 'open' and f.detail like ${`${channel}: fails %`} and string_to_array(split_part(f.detail, ': fails ', 2), ', ') && array[${sql.join(words.map((w) => sql`${w}`), sql`, `)}]::text[]) and ${notPersonLast(channel)})`;
}

/** The failed checks to show for these leads on this channel: an open note, on a draft no person wrote last. */
export async function failedChecks(db: Db, tenantId: string, ids: string[], channel: HoldChannel): Promise<Map<string, CheckWord[]>> {
  if (!ids.length) return new Map();
  const notes = await db
    .select({ id: leadFlags.leadId, detail: leadFlags.detail })
    .from(leadFlags)
    .where(and(eq(leadFlags.tenantId, tenantId), inArray(leadFlags.leadId, ids), eq(leadFlags.rule, CHECK_RULE), eq(leadFlags.status, "open")));
  const words = notes.map((n) => ({ id: n.id, w: checksIn(n.detail, channel) })).filter((n) => n.w.length);
  if (!words.length) return new Map();
  const last = await db
    .select({ id: leadCells.leadId, kind: sql<string>`(array_agg(${leadCells.actorKind} order by ${leadCells.id} desc))[1]` })
    .from(leadCells)
    .where(and(eq(leadCells.tenantId, tenantId), inArray(leadCells.leadId, words.map((w) => w.id)), eq(leadCells.column, field(channel)), eq(leadCells.outcome, "applied")))
    .groupBy(leadCells.leadId);
  const person = new Set(last.filter((l) => l.kind === "person").map((l) => l.id));
  return new Map(words.filter((w) => !person.has(w.id)).map((w) => [w.id, w.w]));
}

/** A lead's failed checks by draft cell, for its panel. */
export async function draftChecksOf(db: Db, tenantId: string, id: string): Promise<Record<string, CheckWord[]>> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return {};
  const [e, w] = await Promise.all([failedChecks(db, tenantId, [id], "email"), failedChecks(db, tenantId, [id], "whatsapp")]);
  return { ...(e.get(id) ? { draft_email: e.get(id)! } : {}), ...(w.get(id) ? { draft_whatsapp: w.get(id)! } : {}) };
}

/** The draft cells of a lead a quality note is open on and no person wrote last: the ones a writer may rewrite while the
 *  lead waits for its research (lib/research-first.ts). The switch above does not change this. */
export async function rewritable(db: Db, tenantId: string, id: string): Promise<Set<string>> {
  return new Set(Object.keys(await draftChecksOf(db, tenantId, id)));
}
