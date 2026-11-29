import { jsonResponse } from "@/lib/json-response";
import { liveWeb } from "@/lib/web-read";

// The family's web activity for the world's WEB terminal: polled every 12 s, read-only.
export async function GET(req: Request) {
  try {
    return jsonResponse(req, await liveWeb());
  } catch (err) {
    return Response.json({ error: `could not read the web activity: ${err instanceof Error ? err.message : String(err)}` }, { status: 500 });
  }
}
