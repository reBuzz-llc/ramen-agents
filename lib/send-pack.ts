// The Monday send pack: on the Clock home, each person's ten leads to email, already taken for them
// so nobody else sends the same one, each with its draft and its open flags, Copy and Mark sent in place. A pack holds
// the person's taken leads that are not sent and have no result; "Fill my pack" (and every Mark sent) takes the next
// ones from Send next's order that nobody holds, up to ten, none once the person's send limit is reached. Marking sends the lead as the person (Email Sent, result
// Emailed, today) and closes the claim. The owner also sees everyone's packs.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { accept, closeClaim, release } from "./claims";
import type { Db } from "./db";
import { todayOf } from "./send-goals-db";
import { claims, leadFlags, leads, users } from "./db/schema";
import { changedSince, lastPersonEdit } from "./draft-edits";
import { failedChecks } from "./draft-checks";
import type { CheckWord } from "./draft-checks-words";
import { emailMayGo } from "./cross-channel";
import { isHeld, notHeld, withReason, type HeldLead } from "./held-drafts";
import { attachmentNames } from "./lead-queue";
import { withFirstLink } from "./lead-sends";
import { writeLead, type Actor } from "./leads";
import { sendNext } from "./send-next";
import { industryGroup } from "./lead-filters";

export const PACK = 10;

export type PackLead = {
  id: string;
  business: string;
  contact: string | null;
  role: string | null;
  email: string | null;
  draft: string | null;
  pkg: string | null;
  /** The sample site the team made: Copy draft ends with it. */
  sample: string | null;
  /** This lead has a sample, and its link goes after a reply. */
  sampleHeld: boolean;
  /** The Validator's open flags; `changed`: a person edited the draft after the flag was raised (checked on its next run). */
  flags: { rule: string; detail: string; changed: boolean }[];
  attachments: string[];
  takenAt: string;
  /** The quality checks this draft fails (never a person's). */
  checks: CheckWord[];
};

const notSent = and(eq(leads.archived, false), emailMayGo);

/** One person's pack: the leads they hold that are not sent and have no result, oldest taken first. */
export async function packOf(db: Db, tenantId: string, userId: string): Promise<PackLead[]> {
  const rows = await db
    .select({ id: leads.id, business: leads.business, contact: leads.contactPerson, role: leads.contactRole, email: leads.businessEmail, draft: leads.draftEmail, pkg: leads.package, sample: leads.sampleUrl, takenAt: claims.at })
    .from(claims)
    .innerJoin(leads, and(eq(leads.tenantId, claims.tenantId), eq(sql`${leads.id}::text`, claims.pageId)))
    .where(and(eq(claims.tenantId, tenantId), eq(claims.userId, userId), eq(claims.kind, "email"), notSent, notHeld("email")))
    .orderBy(asc(claims.at), asc(leads.business));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [flags, files, edited, checks] = await Promise.all([
    db.select({ leadId: leadFlags.leadId, rule: leadFlags.rule, detail: leadFlags.detail, firstSeen: leadFlags.firstSeen }).from(leadFlags).where(and(eq(leadFlags.tenantId, tenantId), inArray(leadFlags.leadId, ids), eq(leadFlags.status, "open"))),
    attachmentNames(db, tenantId, ids),
    lastPersonEdit(db, tenantId, ids, "draft_email"),
    failedChecks(db, tenantId, ids, "email"),
  ]);
  return withFirstLink(db, tenantId, "email", rows.map((r) => ({
    ...r,
    takenAt: new Date(r.takenAt).toISOString(),
    flags: flags.filter((f) => f.leadId === r.id).map((f) => ({ rule: f.rule, detail: f.detail, changed: changedSince(f.firstSeen, edited.get(r.id)) })),
    attachments: files.get(r.id) ?? [],
    checks: checks.get(r.id) ?? [],
  })));
}

/** The leads a person holds that packOf leaves out because their draft is on hold. */
export async function heldPack(db: Db, tenantId: string, userId: string): Promise<HeldLead[]> {
  const rows = await db
    .select({ id: leads.id, business: leads.business })
    .from(claims)
    .innerJoin(leads, and(eq(leads.tenantId, claims.tenantId), eq(sql`${leads.id}::text`, claims.pageId)))
    .where(and(eq(claims.tenantId, tenantId), eq(claims.userId, userId), eq(claims.kind, "email"), notSent, isHeld("email")))
    .orderBy(asc(claims.at), asc(leads.business));
  return withReason(db, tenantId, rows, "email");
}

/** What a person may ask their pack to hold: a kind of business (industry group), a city, a package, with or without a
 *  sample site. Empty means any. */
export type PackFilter = { group?: string; city?: string; pkg?: string; sample?: "yes" | "no" };
type Candidate = { id: string; group: string; city: string; pkg: string; sample: boolean };
const cityOf = (city: string | null, state: string | null) => [city?.trim(), state?.trim()].filter(Boolean).join(", ");

/** Send next's leads a pack may take (nobody holds them, a draft, not sent yet), in its order, with what a filter reads. */
async function candidates(db: Db, tenantId: string): Promise<Candidate[]> {
  const rows = (await sendNext(db, tenantId)).rows.filter((r) => !r.takenBy && !!r.draft && r.emailStatus !== "Email Sent");
  if (!rows.length) return [];
  const facts = new Map(
    (await db.select({ id: leads.id, industry: leads.industry, city: leads.city, state: leads.state }).from(leads).where(and(eq(leads.tenantId, tenantId), inArray(leads.id, rows.map((r) => r.id))))).map((l) => [l.id, l]),
  );
  return rows.map((r) => {
    const f = facts.get(r.id);
    return { id: r.id, group: industryGroup(f?.industry ?? ""), city: cityOf(f?.city ?? null, f?.state ?? null), pkg: r.pkg ?? "", sample: !!r.sample || !!r.sampleHeld };
  });
}

const fits = (c: Candidate, f: PackFilter) => (!f.group || c.group === f.group) && (!f.city || c.city === f.city) && (!f.pkg || c.pkg === f.pkg) && (!f.sample || c.sample === (f.sample === "yes"));

/** The choices for "Fill my pack", each with how many leads Send next has for it now, most first. */
export async function packChoices(db: Db, tenantId: string): Promise<{ total: number; groups: [string, number][]; cities: [string, number][]; pkgs: [string, number][]; sample: { yes: number; no: number }; leads: Omit<Candidate, "id">[] }> {
  const all = await candidates(db, tenantId);
  const count = (key: (c: Candidate) => string) => {
    const m = new Map<string, number>();
    for (const c of all) if (key(c)) m.set(key(c), (m.get(key(c)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  // the leads' facts without their ids, so the chooser counts a combination before anything is taken
  return { total: all.length, groups: count((c) => c.group), cities: count((c) => c.city), pkgs: count((c) => c.pkg), sample: { yes: all.filter((c) => c.sample).length, no: all.filter((c) => !c.sample).length }, leads: all.map((c) => ({ group: c.group, city: c.city, pkg: c.pkg, sample: c.sample })) };
}

/** Top a person's pack up from Send next's order (leads nobody holds, with a draft), the ones that fit `filter` first
 *  and only those: up to ten, none once their send limit is reached (the pack waits for the next day). Returns how
 *  many were taken. */
export async function fillPack(db: Db, tenantId: string, userId: string, filter: PackFilter = {}): Promise<number> {
  if ((await todayOf(db, tenantId, userId)).email.left <= 0) return 0;
  const have = (await packOf(db, tenantId, userId)).length;
  const target = PACK;
  if (have >= target) return 0;
  let added = 0;
  for (const c of await candidates(db, tenantId)) {
    if (have + added >= target) break;
    if (!fits(c, filter)) continue;
    const got = await accept(db, tenantId, c.id, userId);
    if (got.ok) added++;
  }
  return added;
}

/** A filter from a request: known keys, short strings only. */
export function packFilterOf(v: unknown): PackFilter {
  if (!v || typeof v !== "object") return {};
  const o = v as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === "string" && x.trim() && x.length <= 120 ? x.trim() : undefined);
  return { group: str(o.group), city: str(o.city), pkg: str(o.pkg), sample: o.sample === "yes" || o.sample === "no" ? o.sample : undefined };
}

/** Mark one pack lead sent as the person (the drawer's "Mark email sent" step), close its claim, and top the pack up. */
export async function markPackSent(db: Db, tenantId: string, leadId: string, who: { userId: string; name: string }, now = new Date()): Promise<{ ok: true; added: number } | { ok: false; error: string }> {
  const [c] = await db.select({ userId: claims.userId }).from(claims).where(and(eq(claims.tenantId, tenantId), eq(claims.pageId, leadId)));
  if (!c || c.userId !== who.userId) return { ok: false, error: "This lead is not in your pack any more." };
  const actor: Actor = { kind: "person", name: who.name, userId: who.userId };
  const r = await writeLead(db, tenantId, { id: leadId }, { email_status: "Email Sent", result: "Emailed", result_date: now.toISOString().slice(0, 10) }, actor);
  if (!r.ok) return { ok: false, error: r.message };
  await closeClaim(db, tenantId, leadId);
  return { ok: true, added: await fillPack(db, tenantId, who.userId) };
}

/** Everyone's packs, for the owner: each person holding leads, with how many and which. */
export async function allPacks(db: Db, tenantId: string): Promise<{ userId: string; name: string; leads: { id: string; business: string }[] }[]> {
  const rows = await db
    .select({ userId: claims.userId, name: sql<string>`coalesce(nullif(trim(${users.name}), ''), split_part(${users.email}, '@', 1))`, id: leads.id, business: leads.business })
    .from(claims)
    .innerJoin(users, eq(users.id, claims.userId))
    .innerJoin(leads, and(eq(leads.tenantId, claims.tenantId), eq(sql`${leads.id}::text`, claims.pageId)))
    .where(and(eq(claims.tenantId, tenantId), eq(claims.kind, "email"), notSent, notHeld("email")))
    .orderBy(asc(users.name), asc(claims.at));
  const by = new Map<string, { userId: string; name: string; leads: { id: string; business: string }[] }>();
  for (const r of rows) {
    const p = by.get(r.userId) ?? { userId: r.userId, name: r.name, leads: [] };
    p.leads.push({ id: r.id, business: r.business });
    by.set(r.userId, p);
  }
  return [...by.values()];
}

/** Give leads back from a person's pack, so Send next can offer them to someone else: the ones named, or the whole pack.
 *  Only their own email pack's leads; anything else named is left alone. Returns how many went back. */
export async function giveBack(db: Db, tenantId: string, userId: string, ids: string[] | "all"): Promise<number> {
  const mine = (await packOf(db, tenantId, userId)).map((l) => l.id);
  const back = ids === "all" ? mine : mine.filter((id) => ids.includes(id));
  let n = 0;
  for (const id of back) if ((await release(db, tenantId, id, { userId, role: "member" })).ok) n++;
  return n;
}
