// Wide rows kept in this process by their content hash. A reader that needs a handful of wide rows (the Site Builder's
// queue reads ~60 leads with their site facts and ~20 samples with their copy on every call, ~0.5 MB) first asks the
// database for each row's hash (md5 of the whole row, 32 characters, worked out in the database), and reads in full only
// the rows it has not seen in that form. The lists the Validator pushes (send-next, research-first) are kept the same
// way. Any change to a row changes its hash, whichever column it touched and whether or not it moved updated_at or rev.
//
// PEEK_ROW_CACHE=0 reads every row in full each time, as before.
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "./db";
import { leadLists } from "./db/schema";

const KEEP = 2_000;
const g = globalThis as { __rowCache?: Map<string, { h: string; row: unknown }> };
const store = () => (g.__rowCache ??= new Map());

export const rowCacheOn = () => process.env.PEEK_ROW_CACHE !== "0";
/** Rows served from the cache and rows read in full (the tests read these). */
export const rowCacheStats = { hit: 0, miss: 0 };

/** The rows for these ids at these hashes: from the cache where the hash matches, the rest read in full with one `fetch`. */
export async function byHash<T>(kind: string, refs: { id: string; h: string }[], fetch: (ids: string[]) => Promise<T[]>, idOf: (r: T) => string): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  const want: string[] = [];
  const hashOf = new Map<string, string>();
  for (const r of refs) {
    if (hashOf.has(r.id)) continue;
    hashOf.set(r.id, r.h);
    const got = rowCacheOn() ? store().get(`${kind}:${r.id}`) : undefined;
    if (got && got.h === r.h) {
      out.set(r.id, got.row as T);
      store().delete(`${kind}:${r.id}`);
      store().set(`${kind}:${r.id}`, got); // the newest at the end: the oldest leave first
      rowCacheStats.hit++;
    } else want.push(r.id);
  }
  if (want.length) {
    rowCacheStats.miss += want.length;
    for (const row of await fetch(want)) {
      const id = idOf(row);
      out.set(id, row);
      // kept under the hash asked for: a row that changed in between has another hash next time and is read again
      if (rowCacheOn()) store().set(`${kind}:${id}`, { h: hashOf.get(id) ?? "", row });
    }
    while (store().size > KEEP) store().delete(store().keys().next().value!);
  }
  return out;
}

/** A pushed list's data (lead_lists), read in full only when it changed; null when there is none. */
export async function listData(db: Db, tenantId: string, name: string): Promise<Record<string, unknown> | null> {
  const where = and(eq(leadLists.tenantId, tenantId), eq(leadLists.name, name));
  const [x] = await db.select({ h: sql<string>`md5(${leadLists.data}::text)` }).from(leadLists).where(where);
  if (!x) return null;
  const key = `${tenantId}:${name}`;
  const got = await byHash("list", [{ id: key, h: x.h }], async () => (await db.select({ data: leadLists.data }).from(leadLists).where(where)).map((l) => ({ key, data: l.data })), (r) => r.key);
  return (got.get(key)?.data as Record<string, unknown> | undefined) ?? null;
}

/** Forget every kept row (the tests). */
export function dropRowCache(): void {
  store().clear();
}
