import { and, asc, eq, gt, sql } from "drizzle-orm";
import { fail, failed, keyed, metered, notModified } from "@/lib/board-api";
import { sha256 } from "@/lib/crypto";
import { leadFlags } from "@/lib/db/schema";

// GET /v1/flags?actor=validator&status=open&after=<id>&limit=1000 (board:read): the company's lead flags as ids and rule
// codes only, {flags: [{id, row_id, rule, status, created_at}], next, more}, in id order (ask again with after=next
// while more). An ETag from the flags' fingerprint, worked out in the database: an unchanged set answers 304.
const STATUSES = ["open", "resolved"];
export async function GET(req: Request) {
  const k = await keyed(req, "board:read");
  if ("res" in k) return k.res;
  const q = new URL(req.url).searchParams;
  const status = q.get("status") ?? "";
  const actor = (q.get("actor") ?? "").slice(0, 80);
  const after = q.get("after") ?? "";
  const limit = Math.min(Math.max(Number(q.get("limit") ?? 1000) || 1000, 1), 5000);
  if (status && !STATUSES.includes(status)) return fail(400, "bad_query", "status is open or resolved");
  if (after && !/^[0-9a-f-]{36}$/i.test(after)) return fail(400, "bad_query", "after is a flag id");
  try {
    const where = and(eq(leadFlags.tenantId, k.key.tenantId), status ? eq(leadFlags.status, status) : undefined, actor ? eq(leadFlags.actor, actor) : undefined);
    const [fp] = await k.d.select({ tag: sql<string>`md5(coalesce(string_agg(${leadFlags.id}::text || ${leadFlags.status}, '' order by ${leadFlags.id}), ''))` }).from(leadFlags).where(where);
    const etag = `W/"flags-${fp?.tag ?? ""}-${sha256(q.toString()).slice(0, 12)}"`;
    if (req.headers.get("if-none-match") === etag) return notModified(k.d, k.key, etag);
    const rows = await k.d
      .select({ id: leadFlags.id, row_id: leadFlags.leadId, rule: leadFlags.rule, status: leadFlags.status, created_at: leadFlags.firstSeen })
      .from(leadFlags)
      .where(and(where, after ? gt(leadFlags.id, after) : undefined))
      .orderBy(asc(leadFlags.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    return metered(k.d, k.key, { flags: page.map((r) => ({ ...r, created_at: r.created_at.toISOString() })), next: page.at(-1)?.id ?? null, more: rows.length > limit }, { etag });
  } catch (err) {
    return failed(err, "v1.flags");
  }
}
