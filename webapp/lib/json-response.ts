// Server-side only: JSON for the route handlers. Next 16.5 compresses route-handler responses itself and removes a
// handler's own content-encoding, so a hand-made gzip would be compressed twice and the browser could not read it.
import { createHash } from "node:crypto";

export function jsonResponse(_req: Request, body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  const headers: Record<string, string> = { "content-type": "application/json", "cache-control": "no-store", vary: "accept-encoding", ...init.headers };
  return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
}

export const etagOf = (text: string) => `"${createHash("sha256").update(text).digest("hex").slice(0, 32)}"`;

/** JSON with an ETag: a caller that sends the current tag back gets a 304 with no body. */
export function etagResponse(req: Request, body: unknown): Response {
  const tag = etagOf(JSON.stringify(body));
  if (req.headers.get("if-none-match") === tag) return new Response(null, { status: 304, headers: { etag: tag, "cache-control": "no-store", vary: "accept-encoding" } });
  return jsonResponse(req, body, { headers: { etag: tag } });
}
