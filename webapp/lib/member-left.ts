import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ROSTER = "common-data/family-roster.toml";

/** The card's line. Pure. */
export function memberLeftLine(slug: string, left: { was: boolean; on: string }): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(left.on);
  const when = m ? ` on ${MONTHS[+m[2] - 1]} ${+m[3]}, ${m[1]}` : "";
  return left.was ? `${slug} was removed from the team${when}, so it has no card here.` : `${slug} is not on the team, so it has no card here.`;
}

/** Whether the slug was ever on the roster and the day its line went. */
export async function memberLeft(slug: string, bots: string): Promise<{ was: boolean; on: string } | null> {
  if (!SLUG.test(slug)) return null;
  const line = `slug = "${slug}"`;
  const now = await readFile(/*turbopackIgnore: true*/ path.join(bots, ROSTER), "utf8").catch(() => "");
  if (now.includes(line)) return null; // on the team: nothing to say
  try {
    const { stdout } = await run("git", ["-C", bots, "log", "-1", "--format=%cs", `-S${line}`, "--", ROSTER], { timeout: 5000 });
    const on = stdout.trim();
    return { was: !!on, on: /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : "" };
  } catch {
    return { was: false, on: "" };
  }
}
