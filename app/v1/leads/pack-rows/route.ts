import { failed, keyed, metered, notModified } from "@/lib/board-api";
import { packRows, packRowsTag } from "@/lib/pack-rows";

// GET /v1/leads/pack-rows (board:read): the leads about to be sent, as ids only.
// {generated_at, send_next: {rev, generated_at, pushed_at}, next_size: {email, whatsapp}, senders: {email, whatsapp},
//  rows: [{id, channel: "email"|"whatsapp", state: "in_pack"|"next", rank, draft}]}; rank counts from 1 within a channel
// and state. How the rows are chosen: lib/pack-rows.ts. An ETag over the answer (all but generated_at): 304 while unchanged.
export async function GET(req: Request) {
  const k = await keyed(req, "board:read");
  if ("res" in k) return k.res;
  try {
    const p = await packRows(k.d, k.key.tenantId);
    const etag = packRowsTag(p);
    if (req.headers.get("if-none-match") === etag) return notModified(k.d, k.key, etag);
    return metered(k.d, k.key, p, { etag });
  } catch (err) {
    return failed(err, "v1.leads.pack-rows");
  }
}
