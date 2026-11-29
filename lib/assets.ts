// The Asset page's two lists: the rate card and the packages, so the owner's Notion "What we have"
// page can retire. The page, PUT /v1/assets/* (an assets:write key) and GET /v1/assets/* (any board:read key: the
// Validator's price guard, the Writer's offer reader) all go through here. A save sends the whole list in the order it
// should read: rows with an id are kept (and only touched when they changed), rows without one are added, rows left out
// are deleted. One transaction, so a reader never sees half a list.
import { and, asc, desc, eq, inArray, isNotNull, max, ne, sql, type SQL } from "drizzle-orm";
import type { Db } from "./db";
import { assetPackageChanges, assetPackages, assetRates, assetSections } from "./db/schema";
import { unmasked } from "./family";

export const MAX_ITEMS = 200;
export const STATUSES = ["draft", "published"] as const;
export type PackageStatus = (typeof STATUSES)[number];
/** A package taken off the list without deleting it (a duplicate folded into the one kept, or an offer moved off
 *  Packages): only a person sets or restores it, on the Packages page; it is in no list a key reads, and no key can touch it. */
export const SET_ASIDE = "set_aside";

export type RateIn = { id?: string; line: string };
export type PackageIn = {
  id?: string;
  name: string;
  price: string;
  offer: string;
  buyer: string;
  deliverables: string[];
  status: PackageStatus;
  /** The ready-to-send email, line breaks kept: the Outreach Writer builds a package's first email on it. */
  email: string;
  /** Why this package and price, and the pages it rests on (a handover's, or the Notion toggle's). */
  why: string;
  sources: string[];
  /** The pain point it fixes, one sentence in the words a lead's pain points use. */
  solves?: string;
  /** What others charge for the same, each with where it was read and the month checked; never in the email. */
  competitors?: Competitor[];
  /** A key restoring a draft's record: the handover, the review, when it was made and by whom, as
   *  GET /v1/assets/packages gives them. Only the fields an item carries are written, and only on drafts. */
  restore?: Restore;
};
export type Competitor = { name: string; price: string; url: string; checked: string };
export type Restore = Partial<{ handedOverBy: string | null; handedOverAt: Date | null; reviewedBy: string | null; reviewedAt: Date | null; reviewVerdict: "approve" | "revise" | null; reviewNote: string | null; createdAt: Date; updatedBy: string }>;
export type Rate = { id: string; position: number; line: string; offer: string; price: string; updatedAt: string; updatedBy: string };
export type Proposal = { fields: PackagePatch; evidence: string; note: string; by: string; via: string; at: string };
export type Package = PackageIn & {
  solves: string;
  competitors: Competitor[];
  /** An agent's change waiting for a person's Apply or Dismiss; null when none. */
  proposal: Proposal | null;
  id: string;
  position: number;
  updatedAt: string;
  updatedBy: string;
  /** A bot's handover: who handed it over and when. */
  handedOverBy: string | null;
  handedOverAt: string | null;
  /** An agent's review of a bot's draft: who, when, approve or revise, and a short note. */
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewVerdict: "approve" | "revise" | null;
  reviewNote: string | null;
};
export const SECTION_KINDS = ["text", "rates"] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];
export type SectionIn = { id?: string; title: string; kind: SectionKind; body: string };
export type Section = SectionIn & { id: string; position: number; updatedAt: string; updatedBy: string };
export type Checked<T> = { ok: true; items: T[] } | { ok: false; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** Text whose line breaks matter (an email): each line trimmed at the end, runs of blank lines kept to one. */
const block = (v: unknown, max: number) =>
  typeof v === "string"
    ? v
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((l) => l.replace(/\s+$/, ""))
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, max)
    : "";
/** Competitor lines: at most 6, each with a name; the page an https address or nothing; checked a short date ("2026-11"). */
export function competitorsOf(v: unknown): Competitor[] | { error: string } {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return { error: "competitors is a list: [{name, price, url, checked}]" };
  if (v.length > 6) return { error: "at most 6 competitors" };
  const out: Competitor[] = [];
  for (const [i, x] of v.entries()) {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    const name = str(o.name, 80);
    if (!name) return { error: `competitor ${i + 1} has no name` };
    const url = str(o.url, 300);
    if (url && !/^https:\/\/[^\s]+$/i.test(url)) return { error: `competitor ${i + 1}: the page is an https address` };
    out.push({ name, price: str(o.price, 80), url, checked: str(o.checked, 20) });
  }
  return out;
}
const urls = (v: unknown) => (Array.isArray(v) ? v.map((u) => str(u, 500)).filter((u) => /^https?:\/\//i.test(u)).slice(0, 20) : []);

/** "Starter Website: a free one-page sample ..." -> offer "Starter Website", price the rest; no ": " -> all offer. */
export function splitLine(line: string): { offer: string; price: string } {
  const i = line.indexOf(": ");
  return i < 0 ? { offer: line.trim(), price: "" } : { offer: line.slice(0, i).trim(), price: line.slice(i + 2).trim() };
}

const idOf = (v: unknown): string | undefined | null => (v === undefined || v === null || v === "" ? undefined : typeof v === "string" && UUID.test(v) ? v : null);

const RESTORE_KEYS = ["handed_over_by", "handed_over_at", "reviewed_by", "reviewed_at", "review_verdict", "review_note", "created_at", "updated_by"] as const;

/** The record fields a key's item carries (snake_case, as GET gives them); a key that is present is written, null clears. */
function restoreOf(o: Record<string, unknown>): { restore: Restore } | { error: string } {
  const r: Restore = {};
  const text = (v: unknown, n: number) => (v === null ? null : str(v, n) || null);
  const date = (v: unknown, k: string): Date | null | { error: string } => {
    if (v === null) return null;
    const d = typeof v === "string" ? new Date(v) : null;
    return d && !Number.isNaN(d.getTime()) ? d : { error: `${k} is not a date` };
  };
  for (const k of RESTORE_KEYS) {
    if (!(k in o) || o[k] === undefined) continue;
    const v = o[k];
    if (k === "handed_over_by") r.handedOverBy = text(v, 80);
    if (k === "reviewed_by") r.reviewedBy = text(v, 80);
    if (k === "review_note") r.reviewNote = text(v, 500);
    if (k === "updated_by" && typeof v === "string" && v.trim()) r.updatedBy = v.trim().slice(0, 80);
    if (k === "review_verdict") {
      if (v !== null && v !== "approve" && v !== "revise") return { error: "review_verdict is approve, revise or null" };
      r.reviewVerdict = v as "approve" | "revise" | null;
    }
    if (k === "handed_over_at" || k === "reviewed_at" || k === "created_at") {
      const d = date(v, k);
      if (d && "error" in d) return d;
      if (k === "handed_over_at") r.handedOverAt = d as Date | null;
      if (k === "reviewed_at") r.reviewedAt = d as Date | null;
      if (k === "created_at" && d) r.createdAt = d as Date;
    }
  }
  return { restore: r };
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v === null || v === undefined ? null : String(v));
const RESTORE_COLUMNS: (keyof Restore)[] = ["handedOverBy", "handedOverAt", "reviewedBy", "reviewedAt", "reviewVerdict", "reviewNote", "createdAt", "updatedBy"];

/** A key's list without ids: each item without an id takes the id of the existing row of the same
 *  name (case-insensitive, first not already named by id), so a re-sent list updates in place and never deletes and
 *  re-creates rows (which lost their handover and review on 2026-11-09). */
export function withIdsByName<T extends { id?: string; name: string }>(existing: { id: string; name: string }[], items: T[]): T[] {
  const taken = new Set(items.map((i) => i.id).filter(Boolean));
  return items.map((it) => {
    if (it.id) return it;
    const row = existing.find((r) => !taken.has(r.id) && r.name.trim().toLowerCase() === it.name.trim().toLowerCase());
    if (!row) return it;
    taken.add(row.id);
    return { ...it, id: row.id };
  });
}

/** A key may restore a draft's record only: a published package's handover, review or authorship is not rewritten. */
export function keyMayNotRestore(existing: Package[], items: PackageIn[]): string | null {
  const byId = new Map(existing.map((p) => [p.id, p]));
  for (const it of items) {
    if (!it.restore) continue;
    const was = it.id ? byId.get(it.id) : undefined;
    const published = it.status === "published" || was?.status === "published";
    if (!published) continue;
    const differs = RESTORE_COLUMNS.some((k) => k in it.restore! && k !== "createdAt" && iso(it.restore![k]) !== iso((was as Record<string, unknown> | undefined)?.[k] ?? null));
    if (differs) return `"${it.name}" is published; its handover, review and authorship are not changed by a key`;
  }
  return null;
}

/** A rate list from a page or a key: strings or {id?, line}; empty lines dropped. */
export function checkRates(input: unknown): Checked<RateIn> {
  if (!Array.isArray(input)) return { ok: false, message: "send rates as a list: [{line}] or [\"Offer: price\"]" };
  if (input.length > MAX_ITEMS) return { ok: false, message: `at most ${MAX_ITEMS} rate lines` };
  const items: RateIn[] = [];
  for (const [i, x] of input.entries()) {
    const o = typeof x === "string" ? { line: x } : x && typeof x === "object" ? (x as Record<string, unknown>) : null;
    if (!o) return { ok: false, message: `rate ${i + 1} is neither a line nor {line}` };
    const id = idOf(o.id);
    if (id === null) return { ok: false, message: `rate ${i + 1} has an id that is not one of Peek's` };
    const line = str(o.line, 1000);
    if (line) items.push({ id, line });
  }
  return { ok: true, items };
}

/** A package list: a name each; status draft unless "published"; deliverables a list of lines (or one per line). */
export function checkPackages(input: unknown, opts: { restore?: boolean } = {}): Checked<PackageIn> {
  if (!Array.isArray(input)) return { ok: false, message: "send packages as a list: [{name, price, offer, buyer, deliverables, status}]" };
  if (input.length > MAX_ITEMS) return { ok: false, message: `at most ${MAX_ITEMS} packages` };
  const items: PackageIn[] = [];
  for (const [i, x] of input.entries()) {
    if (!x || typeof x !== "object" || Array.isArray(x)) return { ok: false, message: `package ${i + 1} is not an object` };
    const o = x as Record<string, unknown>;
    const id = idOf(o.id);
    if (id === null) return { ok: false, message: `package ${i + 1} has an id that is not one of Peek's` };
    const name = str(o.name, 200);
    if (!name) return { ok: false, message: `package ${i + 1} has no name` };
    if (o.status !== undefined && !STATUSES.includes(o.status as PackageStatus)) return { ok: false, message: `package ${i + 1}: status is draft or published` };
    const raw = Array.isArray(o.deliverables) ? o.deliverables : typeof o.deliverables === "string" ? o.deliverables.split("\n") : [];
    const deliverables = raw.map((d) => str(d, 1000)).filter(Boolean).slice(0, 50);
    items.push({
      id,
      name,
      price: str(o.price, 1000),
      offer: str(o.offer, 1000),
      buyer: str(o.buyer, 1000),
      deliverables,
      status: (o.status as PackageStatus) ?? "draft",
      email: block(o.email, 8000),
      why: str(o.why, 2000),
      sources: urls(o.sources),
      solves: str(o.solves, 300),
      competitors: [],
    });
    const comp = competitorsOf(o.competitors);
    if ("error" in comp) return { ok: false, message: `package ${i + 1}: ${comp.error}` };
    items[items.length - 1].competitors = comp;
    if (opts.restore) {
      const r = restoreOf(o);
      if ("error" in r) return { ok: false, message: `package ${i + 1}: ${r.error}` };
      if (Object.keys(r.restore).length) items[items.length - 1].restore = r.restore;
    }
  }
  return { ok: true, items };
}

export async function listRates(db: Db, tenantId: string): Promise<Rate[]> {
  const rows = await db.select().from(assetRates).where(eq(assetRates.tenantId, tenantId)).orderBy(asc(assetRates.position));
  return rows.map((r) => ({ id: r.id, position: r.position, line: r.line, ...splitLine(r.line), updatedAt: r.updatedAt.toISOString(), updatedBy: r.updatedBy }));
}

export async function listPackages(db: Db, tenantId: string, only?: PackageStatus): Promise<Package[]> {
  // a set-aside package is never listed here, whatever is asked
  const status = only && (STATUSES as readonly string[]).includes(only) ? eq(assetPackages.status, only) : ne(assetPackages.status, SET_ASIDE);
  const rows = await db.select().from(assetPackages).where(and(eq(assetPackages.tenantId, tenantId), status)).orderBy(asc(assetPackages.position));
  return rows.map(packageOf);
}

/** The set-aside packages, newest first, for the folded list on the Packages page (a person's view only). */
export async function listSetAside(db: Db, tenantId: string): Promise<(Package & { setAsideAt: string; setAsideBy: string })[]> {
  const rows = await db.select().from(assetPackages).where(and(eq(assetPackages.tenantId, tenantId), eq(assetPackages.status, SET_ASIDE))).orderBy(desc(assetPackages.updatedAt));
  return rows.map((r) => ({ ...packageOf(r), setAsideAt: r.updatedAt.toISOString(), setAsideBy: r.updatedBy }));
}

/** Set packages aside (a draft or a published one), or put set-aside ones back as drafts. A person's press only.
 *  Returns the names changed. */
export async function setAside(db: Db, tenantId: string, ids: string[], by: string, restore = false): Promise<string[]> {
  const want = ids.filter((id) => UUID.test(id));
  if (!want.length) return [];
  const rows = await db
    .update(assetPackages)
    .set({ status: restore ? "draft" : SET_ASIDE, updatedBy: by, updatedAt: new Date() })
    .where(and(eq(assetPackages.tenantId, tenantId), inArray(assetPackages.id, want), restore ? eq(assetPackages.status, SET_ASIDE) : ne(assetPackages.status, SET_ASIDE)))
    .returning();
  return rows.map((r) => r.name);
}

function packageOf(p: typeof assetPackages.$inferSelect): Package {
  return {
    id: p.id,
    position: p.position,
    name: p.name,
    price: p.price,
    offer: p.offer,
    buyer: p.buyer,
    deliverables: p.deliverables,
    status: p.status as PackageStatus,
    email: p.email,
    updatedAt: p.updatedAt.toISOString(),
    updatedBy: p.updatedBy,
    why: p.why,
    sources: p.sources,
    handedOverBy: p.handedOverBy,
    handedOverAt: p.handedOverAt ? p.handedOverAt.toISOString() : null,
    reviewedBy: p.reviewedBy,
    reviewedAt: p.reviewedAt ? p.reviewedAt.toISOString() : null,
    reviewVerdict: p.reviewVerdict === "approve" || p.reviewVerdict === "revise" ? p.reviewVerdict : null,
    reviewNote: p.reviewNote,
    solves: p.solves,
    competitors: Array.isArray(p.competitors) ? p.competitors : [],
    proposal: p.proposal && typeof p.proposal === "object" ? (p.proposal as Proposal) : null,
  };
}

/** The latest change in a list, for the API's top-level updated_at. */
export const latest = (rows: { updatedAt: string }[]) => rows.reduce<string | null>((m, r) => (!m || r.updatedAt > m ? r.updatedAt : m), null);

type Table = typeof assetRates | typeof assetPackages | typeof assetSections;

/** Replace a company's list: keep, change, add and delete in one step. An id from another company, or one that is not
 *  in the list any more, is refused, so a stale page cannot bring a deleted row back under its old id. `known` is the ids
 *  the page loaded: only those can be deleted, so a draft a bot handed over while someone was editing stays (after the
 *  list). The owner's PUT sends no `known` and replaces the whole list. */
async function replace<T extends { id?: string }>(
  db: Db,
  table: Table,
  tenantId: string,
  items: T[],
  by: string,
  same: (row: Record<string, unknown>, item: T) => boolean,
  values: (item: T) => Record<string, unknown>,
  known?: Set<string>,
  byName = false,
  scope?: SQL,
): Promise<{ ok: true; added: number; changed: number; removed: number } | { ok: false; message: string }> {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const existing = (await t.select().from(table).where(scope ? and(eq(table.tenantId, tenantId), scope) : eq(table.tenantId, tenantId))) as unknown as (Record<string, unknown> & { id: string; position: number })[];
    const byId = new Map(existing.map((r) => [r.id, r]));
    // a key's full replace without ids updates the rows of the same name in place
    if (byName && !known) items = withIdsByName(existing as unknown as { id: string; name: string }[], items as unknown as { id?: string; name: string }[]) as unknown as T[];
    const ids = items.map((x) => x.id).filter((x): x is string => !!x);
    if (new Set(ids).size !== ids.length) return { ok: false as const, message: "the same id twice in the list" };
    const unknown = ids.find((id) => !byId.has(id));
    if (unknown) return { ok: false as const, message: `no row ${unknown} here (deleted, or another company's); reload and save again` };
    const keep = new Set(ids);
    const gone = existing.filter((r) => !keep.has(r.id) && (!known || known.has(r.id))).map((r) => r.id);
    const unseen = existing.filter((r) => !keep.has(r.id) && known && !known.has(r.id)).sort((a, b) => a.position - b.position);
    if (gone.length) await t.delete(table).where(and(eq(table.tenantId, tenantId), inArray(table.id, gone)));
    let added = 0;
    let changed = 0;
    const now = new Date();
    for (const [i, item] of items.entries()) {
      const position = i + 1;
      const row = item.id ? byId.get(item.id) : undefined;
      if (!row) {
        await t.insert(table).values({ tenantId, position, updatedBy: by, ...values(item) } as never);
        added++;
      } else if (!same(row, item)) {
        await t.update(table).set({ position, updatedBy: by, updatedAt: now, ...values(item) } as never).where(eq(table.id, row.id));
        changed++;
      } else if (row.position !== position) {
        await t.update(table).set({ position } as never).where(eq(table.id, row.id)); // a move is not an edit
      }
    }
    for (const [i, row] of unseen.entries()) {
      if (row.position !== items.length + i + 1) await t.update(table).set({ position: items.length + i + 1 } as never).where(eq(table.id, row.id));
    }
    return { ok: true as const, added, changed, removed: gone.length };
  });
}

export const saveRates = (db: Db, tenantId: string, items: RateIn[], by: string, known?: Set<string>) =>
  replace(db, assetRates, tenantId, items, by, (r, x) => r.line === x.line, (x) => ({ line: x.line }), known);

export const savePackages = (db: Db, tenantId: string, items: PackageIn[], by: string, known?: Set<string>) =>
  replace(
    db,
    assetPackages,
    tenantId,
    items,
    by,
    (r, x) =>
      r.name === x.name &&
      r.price === x.price &&
      r.offer === x.offer &&
      r.buyer === x.buyer &&
      r.status === x.status &&
      r.email === x.email &&
      r.why === x.why &&
      JSON.stringify(r.sources) === JSON.stringify(x.sources) &&
      JSON.stringify(r.deliverables) === JSON.stringify(x.deliverables) &&
      RESTORE_COLUMNS.every((k) => !x.restore || !(k in x.restore) || iso(r[k]) === iso(x.restore[k])),
    // the record fields only as an item carries them, and on drafts: never cleared by an item that does not
    (x) => ({ name: x.name, price: x.price, offer: x.offer, buyer: x.buyer, deliverables: x.deliverables, status: x.status, email: x.email, why: x.why, sources: x.sources, ...(x.restore && x.status === "draft" ? x.restore : {}) }),
    known,
    true,
    // a set-aside package is out of every list save: never changed, deleted or matched by name here
    ne(assetPackages.status, SET_ASIDE),
  );

/** The ids a page loaded ({known: [...]}), or undefined when the caller sent none (a full replace). */
export function knownIds(v: unknown): Set<string> | undefined {
  return Array.isArray(v) ? new Set(v.filter((x): x is string => typeof x === "string" && UUID.test(x))) : undefined;
}

export type DraftIn = { name: string; price: string; offer: string; buyer: string; deliverables: string[]; why: string; sources: string[]; solves?: string; competitors?: Competitor[] };

/** A bot's handover as a draft package: a name, a price and something the client gets; never a status. */
export function checkDraft(input: unknown): { ok: true; draft: DraftIn } | { ok: false; message: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, message: "send the package: {name, price, buyer, deliverables, offer?, why?, sources?}" };
  const o = input as Record<string, unknown>;
  const name = str(o.name, 200);
  const price = str(o.price, 1000);
  if (!name || !price) return { ok: false, message: "a handed-over package needs a name and a price" };
  const lines = (v: unknown, n: number) => (Array.isArray(v) ? v.map((d) => str(d, 1000)).filter(Boolean).slice(0, n) : []);
  const deliverables = lines(o.deliverables, 50);
  if (!deliverables.length) return { ok: false, message: "a handed-over package needs at least one deliverable" };
  const sources = urls(o.sources);
  const competitors = competitorsOf(o.competitors);
  if ("error" in competitors) return { ok: false, message: competitors.error };
  return { ok: true, draft: { name, price, offer: str(o.offer, 1000), buyer: str(o.buyer, 1000), deliverables, why: str(o.why, 2000), sources, solves: str(o.solves, 300), competitors } };
}

/** A bot's handover lands as a draft: the same bot's earlier draft of that name is updated in place;
 *  otherwise a new draft goes to the end of the list. A published package, or a draft a person made, is never touched,
 *  and nothing a bot sends is ever published: the owner prices and publishes on the page. */
export async function addDraft(db: Db, tenantId: string, d: DraftIn, by: string): Promise<{ id: string; created: boolean } | { refused: string }> {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    // a name already on the list (or set aside) is not handed over again, except as this bot's own draft of it: a change to
    // a package someone kept is proposed on that package (POST /v1/assets/packages/<id>/proposal), never a second row
    const named = await t
      .select({ id: assetPackages.id, name: assetPackages.name, status: assetPackages.status, handedOverBy: assetPackages.handedOverBy, handedOverAt: assetPackages.handedOverAt })
      .from(assetPackages)
      .where(and(eq(assetPackages.tenantId, tenantId), sql`lower(${assetPackages.name}) = ${d.name.toLowerCase()}`))
      .orderBy(asc(assetPackages.position));
    const own = named.some((r) => r.status === "draft" && r.handedOverBy === by && !!r.handedOverAt);
    const taken = named.find((r) => r.status !== SET_ASIDE) ?? named[0];
    if (taken && !own)
      return {
        refused:
          taken.status === SET_ASIDE
            ? `"${taken.name}" was set aside on the Packages page (folded into a kept package, or moved off the list): propose the change on the kept package instead (POST /v1/assets/packages/<id>/proposal)`
            : `"${taken.name}" is already on the Packages page (${taken.status}): propose a change to it with POST /v1/assets/packages/${taken.id}/proposal instead of handing over a second package of that name`,
      };
    const [same] = await t
      .select({ id: assetPackages.id })
      .from(assetPackages)
      .where(
        and(
          eq(assetPackages.tenantId, tenantId),
          eq(assetPackages.status, "draft"),
          eq(assetPackages.handedOverBy, by),
          isNotNull(assetPackages.handedOverAt),
          sql`lower(${assetPackages.name}) = ${d.name.toLowerCase()}`,
        ),
      )
      .limit(1);
    const now = new Date();
    // a new handover is a new text: an earlier review of it no longer applies
    const fields = { ...d, handedOverBy: by, handedOverAt: now, updatedBy: by, updatedAt: now, reviewedBy: null, reviewedAt: null, reviewVerdict: null, reviewNote: null };
    if (same) {
      await t.update(assetPackages).set(fields).where(eq(assetPackages.id, same.id));
      return { id: same.id, created: false };
    }
    const [{ top }] = await t.select({ top: max(assetPackages.position) }).from(assetPackages).where(eq(assetPackages.tenantId, tenantId));
    const [row] = await t
      .insert(assetPackages)
      .values({ tenantId, position: (top ?? 0) + 1, status: "draft", ...fields })
      .returning();
    return { id: row.id, created: true };
  });
}

/** The API's JSON for a rate and a package (snake_case, as the board API answers). */
export const rateJson = (r: Rate) => ({ id: r.id, position: r.position, line: r.line, offer: r.offer, price: r.price, updated_at: r.updatedAt, updated_by: r.updatedBy });
export const packageJson = (p: Package) => ({
  id: p.id,
  position: p.position,
  name: p.name,
  price: p.price,
  offer: p.offer,
  buyer: p.buyer,
  deliverables: p.deliverables,
  status: p.status,
  email: p.email,
  why: p.why,
  sources: p.sources,
  handed_over_by: p.handedOverBy,
  handed_over_at: p.handedOverAt,
  reviewed_by: p.reviewedBy,
  reviewed_at: p.reviewedAt,
  review_verdict: p.reviewVerdict,
  review_note: p.reviewNote,
  updated_at: p.updatedAt,
  updated_by: p.updatedBy,
  solves: p.solves,
  competitors: p.competitors,
  proposal: p.proposal,
});

/** Publish drafts: a person's click only, never a key. Only the company's drafts among `ids` change;
 *  a package already published, or another company's, is left alone. Returns what was published. */
export async function publishPackages(db: Db, tenantId: string, ids: string[], by: string): Promise<{ name: string; price: string }[]> {
  const want = ids.filter((id) => UUID.test(id));
  if (!want.length) return [];
  const rows = await db
    .update(assetPackages)
    .set({ status: "published", updatedBy: by, updatedAt: new Date() })
    .where(and(eq(assetPackages.tenantId, tenantId), eq(assetPackages.status, "draft"), inArray(assetPackages.id, want)))
    .returning();
  return rows.map((r) => ({ name: r.name, price: r.price }));
}

/** A key's PUT must not publish (publishing is a person's click): it may not set a package to
 *  published, change a published package's name or price, or remove a published package. The reason, or null. */
export function keyMayNotPublish(existing: { id: string; name: string; price: string; status: string }[], items: PackageIn[]): string | null {
  const byId = new Map(existing.map((p) => [p.id, p]));
  for (const it of items) {
    const was = it.id ? byId.get(it.id) : undefined;
    if (it.status === "published" && (!was || was.status !== "published")) return `"${it.name}" would be published; only a person publishes, on the Asset page`;
    if (was?.status === "published" && (it.name !== was.name || it.price !== was.price)) return `"${was.name}" is published; its name and price change only on the Asset page`;
  }
  const kept = new Set(items.map((i) => i.id).filter(Boolean));
  const gone = existing.find((p) => p.status === "published" && !kept.has(p.id));
  return gone ? `"${gone.name}" is published; it is removed only on the Asset page` : null;
}

/** A section list from the page or a key: a title or a body each (a section with neither is dropped); kind text unless
 *  "rates"; the body's line breaks and leading spaces kept (they are its lists and levels). */
export function checkSections(input: unknown): Checked<SectionIn> {
  if (!Array.isArray(input)) return { ok: false, message: "send sections as a list: [{title, body, kind?}]" };
  if (input.length > MAX_ITEMS) return { ok: false, message: `at most ${MAX_ITEMS} sections` };
  const items: SectionIn[] = [];
  for (const [i, x] of input.entries()) {
    if (!x || typeof x !== "object" || Array.isArray(x)) return { ok: false, message: `section ${i + 1} is not an object` };
    const o = x as Record<string, unknown>;
    const id = idOf(o.id);
    if (id === null) return { ok: false, message: `section ${i + 1} has an id that is not one of Peek's` };
    if (o.kind !== undefined && !SECTION_KINDS.includes(o.kind as SectionKind)) return { ok: false, message: `section ${i + 1}: kind is text or rates` };
    const title = str(o.title, 200);
    const body = block(o.body, 20_000);
    if (title || body || o.kind === "rates") items.push({ id, title, kind: (o.kind as SectionKind) ?? "text", body });
  }
  if (items.filter((s) => s.kind === "rates").length > 1) return { ok: false, message: "only one section shows the rate card" };
  return { ok: true, items };
}

export async function listSections(db: Db, tenantId: string): Promise<Section[]> {
  const rows = await db.select().from(assetSections).where(eq(assetSections.tenantId, tenantId)).orderBy(asc(assetSections.position));
  return rows.map((s) => ({ id: s.id, position: s.position, title: s.title, kind: s.kind as SectionKind, body: s.body, updatedAt: s.updatedAt.toISOString(), updatedBy: s.updatedBy }));
}

export const saveSections = (db: Db, tenantId: string, items: SectionIn[], by: string, known?: Set<string>) =>
  replace(db, assetSections, tenantId, items, by, (r, x) => r.title === x.title && r.kind === x.kind && r.body === x.body, (x) => ({ title: x.title, kind: x.kind, body: x.body }), known);

export const sectionJson = (s: Section) => ({ id: s.id, position: s.position, title: s.title, kind: s.kind, body: s.body, updated_at: s.updatedAt, updated_by: s.updatedBy });

export type ReviewIn = { name: string; verdict: "approve" | "revise"; note: string; by: string };

/** A review's body checked: {name, verdict: "approve"|"revise", note ≤ 500 characters of masked text, by?}. */
export function checkReview(input: unknown, keyName: string): { ok: true; review: ReviewIn } | { ok: false; message: string } {
  const b = (input ?? {}) as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (!name) return { ok: false, message: "send {name, verdict: approve or revise, note?, by?}" };
  if (b.verdict !== "approve" && b.verdict !== "revise") return { ok: false, message: "verdict must be approve or revise" };
  const note = typeof b.note === "string" ? b.note.replace(/\s+/g, " ").trim() : "";
  if (note.length > 500) return { ok: false, message: "note is longer than 500 characters" };
  const why = unmasked(note);
  if (why) return { ok: false, message: `note has ${why}: send masked text only` };
  const by = typeof b.by === "string" && b.by.trim() ? b.by.trim().slice(0, 80) : keyName;
  return { ok: true, review: { name: name.slice(0, 200), verdict: b.verdict, note, by } };
}

/** Stamp a review on the newest draft of that name an agent handed over (any agent): never a published package, never a
 *  person's draft. Null when there is no such draft. */
export async function reviewDraft(db: Db, tenantId: string, r: ReviewIn, now = new Date()): Promise<{ id: string; reviewedAt: string } | null> {
  const [draft] = await db
    .select({ id: assetPackages.id })
    .from(assetPackages)
    .where(and(eq(assetPackages.tenantId, tenantId), eq(assetPackages.status, "draft"), isNotNull(assetPackages.handedOverBy), isNotNull(assetPackages.handedOverAt), sql`lower(${assetPackages.name}) = ${r.name.toLowerCase()}`))
    .orderBy(desc(assetPackages.handedOverAt))
    .limit(1);
  if (!draft) return null;
  await db.update(assetPackages).set({ reviewedBy: r.by, reviewedAt: now, reviewVerdict: r.verdict, reviewNote: r.note || null }).where(eq(assetPackages.id, draft.id));
  return { id: draft.id, reviewedAt: now.toISOString() };
}

// ---- one package at a time (Edit package used to open every package's form at once) ------------------------------------
/** The fields a person edits on one package; a save sends only the ones that changed, so a price edit never writes the
 *  email (nor anything a bot changed meanwhile in another field). */
export const PACKAGE_FIELDS = ["name", "price", "offer", "buyer", "deliverables", "status", "email", "why", "sources", "solves", "competitors"] as const;
export type PackageField = (typeof PACKAGE_FIELDS)[number];
export type PackagePatch = Partial<Pick<PackageIn, PackageField>>;

/** Pure: the patch's known fields, cleaned as a full save cleans them (one package's checkPackages); or why it is refused. */
export function checkPatch(input: unknown): { ok: true; patch: PackagePatch } | { ok: false; message: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, message: "send the changed fields: {name?, price?, email?, ...}" };
  const o = input as Record<string, unknown>;
  const keys = PACKAGE_FIELDS.filter((k) => k in o);
  if (!keys.length) return { ok: false, message: "nothing changed" };
  // run the one package through the list's own check, with a stand-in name when the name is not being changed
  const c = checkPackages([{ name: "name" in o ? o.name : "x", ...Object.fromEntries(keys.filter((k) => k !== "name").map((k) => [k, o[k]])) }]);
  if (!c.ok) return { ok: false, message: c.message.replace(/^package 1/, "the package") };
  const item = c.items[0];
  return { ok: true, patch: Object.fromEntries(keys.map((k) => [k, item[k]])) as PackagePatch };
}

export type OneResult = { ok: true; package: Package } | { ok: false; status: number; message: string };

/** Change one package's given fields, as `by`. `since` is the package's updatedAt the page loaded: when it changed since,
 *  the save is refused (409, with who changed it), so one person never silently writes over another's edit. */
export async function updatePackage(db: Db, tenantId: string, id: string, patch: PackagePatch, by: string, since?: string): Promise<OneResult> {
  if (!UUID.test(id)) return { ok: false, status: 404, message: "no such package" };
  const [row] = await db.select().from(assetPackages).where(and(eq(assetPackages.tenantId, tenantId), eq(assetPackages.id, id)));
  if (!row) return { ok: false, status: 404, message: "no such package: it was deleted; reload the page" };
  if (row.status === SET_ASIDE) return { ok: false, status: 409, message: `${row.name} is set aside: restore it on the Packages page first` };
  // publishing is the Publish button's (one at a time for a manager, several for the owner), never a Save
  if (patch.status === "published" && row.status !== "published") return { ok: false, status: 400, message: "a draft is published with its Publish button, not with Save" };
  if (since && row.updatedAt.toISOString() !== since)
    return { ok: false, status: 409, message: `${row.name} was changed by ${row.updatedBy || "someone"} at ${row.updatedAt.toISOString().slice(11, 16)} UTC since you opened it: reload to see it, then edit again` };
  const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify((row as Record<string, unknown>)[k])));
  if (Object.keys(changed).length)
    await db.update(assetPackages).set({ ...changed, updatedBy: by, updatedAt: new Date() }).where(eq(assetPackages.id, id));
  const one = (await listPackages(db, tenantId)).find((p) => p.id === id)!;
  return { ok: true, package: one };
}

/** A new package at the end of the list. */
export async function addPackage(db: Db, tenantId: string, item: PackagePatch & { name: string }, by: string): Promise<OneResult> {
  if (item.status === "published") return { ok: false, status: 400, message: "a new package starts as a draft: publish it with its Publish button" };
  const c = checkPackages([item]);
  if (!c.ok) return { ok: false, status: 400, message: c.message.replace(/^package 1/, "the package") };
  const [m] = await db.select({ n: max(assetPackages.position) }).from(assetPackages).where(eq(assetPackages.tenantId, tenantId));
  const x = c.items[0];
  const [row] = await db.insert(assetPackages).values({ tenantId, position: Number(m?.n ?? 0) + 1, updatedBy: by, name: x.name, price: x.price, offer: x.offer, buyer: x.buyer,
    deliverables: x.deliverables, status: x.status, email: x.email, why: x.why, sources: x.sources }).returning();
  return { ok: true, package: (await listPackages(db, tenantId)).find((p) => p.id === row.id)! };
}

/** One package removed (the others keep their order). */
export async function deletePackage(db: Db, tenantId: string, id: string): Promise<{ ok: boolean; message?: string }> {
  if (!UUID.test(id)) return { ok: false, message: "no such package" };
  // a set-aside package stays until the owner says otherwise: Restore it first to delete it
  const gone = await db.delete(assetPackages).where(and(eq(assetPackages.tenantId, tenantId), eq(assetPackages.id, id), ne(assetPackages.status, SET_ASIDE))).returning();
  return gone.length ? { ok: true } : { ok: false, message: "no such package" };
}

// ---- a key's change to one package (for the Validator: approved email rewrites) ----------------------------------------
export const KEY_FIELDS = ["email", "price", "name", "solves", "competitors"] as const;

/** PATCH /v1/assets/packages/<id> with a board:write key: only the given name, price or email change, each change kept in
 *  asset_package_changes (field, before, after, by, key). `since` (the package's updated_at as read) refuses a stale write
 *  (409). A key still never changes a published package's name or price: those wait for the owner (405). */
export async function keyPatchPackage(db: Db, tenantId: string, id: string, raw: unknown, by: string, via: string, since?: string): Promise<OneResult> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, status: 400, message: "send {fields: {email?, price?, name?}, by}" };
  const o = raw as Record<string, unknown>;
  const other = Object.keys(o).find((k) => !(KEY_FIELDS as readonly string[]).includes(k));
  if (other) return { ok: false, status: 400, message: `a key changes only email, price, name, solves or competitors, not ${other}` };
  const c = checkPatch(o);
  if (!c.ok) return { ok: false, status: 400, message: c.message };
  if (!UUID.test(id)) return { ok: false, status: 404, message: "no such package" };
  const [row] = await db.select().from(assetPackages).where(and(eq(assetPackages.tenantId, tenantId), eq(assetPackages.id, id), ne(assetPackages.status, SET_ASIDE)));
  if (!row) return { ok: false, status: 404, message: "no such package" };
  if (row.status === "published" && ((c.patch.name !== undefined && c.patch.name !== row.name) || (c.patch.price !== undefined && c.patch.price !== row.price)))
    return { ok: false, status: 405, message: "a key never changes a published package's name or price: the owner does that on the Packages page" };
  if (row.status === "published" && (c.patch.solves !== undefined || c.patch.competitors !== undefined))
    return { ok: false, status: 405, message: "a key sets solves and competitors on a draft only: a published package's are the owner's" };
  const before = row as Record<string, unknown>;
  const r = await updatePackage(db, tenantId, id, c.patch, by.slice(0, 80) || via, since);
  if (!r.ok) return r;
  const lines = Object.entries(c.patch)
    .filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k]))
    .map(([field, v]) => ({ tenantId, packageId: id, field, old: (before[field] ?? null) as object, new: v as object, by: by.slice(0, 80), via }));
  if (lines.length) await db.insert(assetPackageChanges).values(lines);
  return r;
}

// ---- an agent's proposed change to a package (the owner or a manager applies or dismisses it) -----------------------
export const PROPOSAL_FIELDS = ["name", "price", "offer", "buyer", "deliverables", "email", "why", "solves", "competitors"] as const;
export const EVIDENCE_MAX = 400;

/** A proposal's body: {fields: {...}, evidence, note?, by?}. Evidence is required: what the change rests on. */
export function checkProposal(raw: unknown, keyName: string): { ok: true; proposal: Omit<Proposal, "at" | "via"> } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, message: "send {fields: {name?, price?, offer?, buyer?, deliverables?, email?, why?, solves?, competitors?}, evidence, note?, by?}" };
  const o = raw as Record<string, unknown>;
  const f = o.fields;
  if (!f || typeof f !== "object" || Array.isArray(f)) return { ok: false, message: "send the changed fields as fields: {...}" };
  const other = Object.keys(f).find((k) => !(PROPOSAL_FIELDS as readonly string[]).includes(k));
  if (other) return { ok: false, message: `a proposal changes ${PROPOSAL_FIELDS.join(", ")}; not ${other}` };
  const c = checkPatch(f);
  if (!c.ok) return { ok: false, message: c.message };
  const evidence = typeof o.evidence === "string" ? o.evidence.replace(/\s+/g, " ").trim() : "";
  if (!evidence) return { ok: false, message: "a proposal needs evidence: what it rests on, such as the sends and replies from GET /v1/stats/packages, or a competitor's page and the month it was read" };
  if (evidence.length > EVIDENCE_MAX) return { ok: false, message: `evidence is ${evidence.length} characters; keep it to ${EVIDENCE_MAX}` };
  const note = typeof o.note === "string" ? o.note.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  const by = typeof o.by === "string" && o.by.trim() ? o.by.trim().slice(0, 80) : keyName;
  return { ok: true, proposal: { fields: c.patch, evidence, note, by } };
}

/** Put an agent's proposal on a package (not a set-aside one). One waits at a time: the same agent's newer one replaces
 *  it; another agent's is refused until a person decides. Nothing on the package changes. */
export async function propose(db: Db, tenantId: string, id: string, p: Omit<Proposal, "at" | "via">, via: string, now = new Date()): Promise<OneResult> {
  if (!UUID.test(id)) return { ok: false, status: 404, message: "no such package" };
  const [row] = await db.select().from(assetPackages).where(and(eq(assetPackages.tenantId, tenantId), eq(assetPackages.id, id), ne(assetPackages.status, SET_ASIDE)));
  if (!row) return { ok: false, status: 404, message: "no such package (or it is set aside)" };
  const waiting = row.proposal as Proposal | null;
  if (waiting && waiting.by !== p.by) return { ok: false, status: 409, message: `${waiting.by}'s proposal on ${row.name} waits for a person's Apply or Dismiss` };
  await db.update(assetPackages).set({ proposal: { ...p, via, at: now.toISOString() } }).where(eq(assetPackages.id, row.id));
  return { ok: true, package: (await listPackages(db, tenantId)).find((x) => x.id === row.id)! };
}

/** A person's decision on the waiting proposal: apply writes its fields as that person (Save's rules: Publish stays the
 *  button's), dismiss clears it. */
export async function decideProposal(db: Db, tenantId: string, id: string, apply: boolean, by: string): Promise<OneResult> {
  if (!UUID.test(id)) return { ok: false, status: 404, message: "no such package" };
  const [row] = await db.select().from(assetPackages).where(and(eq(assetPackages.tenantId, tenantId), eq(assetPackages.id, id), ne(assetPackages.status, SET_ASIDE)));
  if (!row) return { ok: false, status: 404, message: "no such package (or it is set aside)" };
  const waiting = row.proposal as Proposal | null;
  if (!waiting) return { ok: false, status: 409, message: `no proposal waits on ${row.name}: reload the page` };
  if (apply) {
    const c = checkPatch(waiting.fields);
    if (!c.ok) return { ok: false, status: 400, message: c.message };
    const r = await updatePackage(db, tenantId, id, c.patch, by);
    if (!r.ok) return r;
  }
  await db.update(assetPackages).set({ proposal: null }).where(eq(assetPackages.id, row.id));
  return { ok: true, package: (await listPackages(db, tenantId)).find((x) => x.id === row.id)! };
}
