import { buildId } from "@/lib/build-id";

export function GET() {
  return Response.json({ build: buildId() }, { headers: { "cache-control": "no-store" } });
}
