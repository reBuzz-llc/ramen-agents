import type { NextRequest } from "next/server";
import { BOTS_DIR } from "@/lib/bots";
import { memberLeft, memberLeftLine } from "@/lib/member-left";

export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("slug") ?? "";
  const left = await memberLeft(slug, BOTS_DIR);
  return Response.json({ line: left ? memberLeftLine(slug, left) : "" }, { headers: { "cache-control": "no-store" } });
}
