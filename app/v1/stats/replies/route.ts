import { failed, keyed, metered, notModified } from "@/lib/board-api";
import { sha256 } from "@/lib/crypto";
import { replyWeeks } from "@/lib/reply-weeks";

// GET /v1/stats/replies (board:read): first messages sent and how many of them have an answer, per channel, over the
// last 7 days and the 7 before, the company's days, today included: {last_7_days: {from, to, email: {sent, replied,
// rate}, whatsapp: {...}}, the_7_before: {...}}. Counts only. How it is counted: lib/reply-weeks.ts. ETag, 304 while unchanged.
export async function GET(req: Request) {
  const k = await keyed(req, "board:read");
  if ("res" in k) return k.res;
  try {
    const w = await replyWeeks(k.d, k.key.tenantId);
    const etag = `W/"replies-${sha256(JSON.stringify(w)).slice(0, 24)}"`;
    if (req.headers.get("if-none-match") === etag) return notModified(k.d, k.key, etag);
    return metered(k.d, k.key, w, { etag });
  } catch (err) {
    return failed(err, "v1.stats.replies");
  }
}
