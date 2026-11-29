import { liveBoard } from "@/lib/board-read";
import { listBots } from "@/lib/bots";

export async function GET() {
  const [board, bots] = await Promise.all([liveBoard(), listBots()]);
  const names = Object.fromEntries(bots.map((b) => [b.slug, b.name]));
  return Response.json({ replies: board.replies, names }, { headers: { "cache-control": "no-store" } });
}
