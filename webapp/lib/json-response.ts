import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

export function jsonResponse(req: Request, body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  const text = JSON.stringify(body);
  const headers: Record<string, string> = { "content-type": "application/json", "cache-control": "no-store", vary: "accept-encoding", ...init.headers };
  if (text.length > 2048 && /\bgzip\b/.test(req.headers.get("accept-encoding") ?? "")) {
    return new Response(gzipSync(text), { status: init.status ?? 200, headers: { ...headers, "content-encoding": "gzip" } });
  }
  return new Response(text, { status: init.status ?? 200, headers });
}

export const etagOf = (text: string) => `"${createHash("sha256").update(text).digest("hex").slice(0, 32)}"`;

/** JSON with an ETag: a caller that sends the current tag back gets a 304 with no body. */
export function etagResponse(req: Request, body: unknown): Response {
  const tag = etagOf(JSON.stringify(body));
  if (req.headers.get("if-none-match") === tag) return new Response(null, { status: 304, headers: { etag: tag, "cache-control": "no-store", vary: "accept-encoding" } });
  return jsonResponse(req, body, { headers: { etag: tag } });
}
