import { readFileSync } from "node:fs";
import path from "node:path";

let cached: string | null = null;
export function buildId(): string {
  if (cached !== null) return cached;
  try {
    cached = readFileSync(/*turbopackIgnore: true*/ path.join(process.cwd(), process.env.NEXT_DIST_DIR || ".next", "BUILD_ID"), "utf8").trim();
  } catch {
    cached = "";
  }
  return cached;
}
