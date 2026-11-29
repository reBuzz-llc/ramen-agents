import { jsonResponse } from "@/lib/json-response";
import { listBots, summarize } from "@/lib/bots";

// Every bot on this Mac with a live status line, for the profile switcher.
export async function GET(req: Request) {
  const bots = await listBots();
  return jsonResponse(req, await Promise.all(bots.map(summarize)));
}
