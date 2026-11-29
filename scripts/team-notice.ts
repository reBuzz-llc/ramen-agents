// Put up, show or take down the team notice (lib/team-notice.ts): the one message at the top of every page until each
// person presses Seen. Only this script sets it; no page and no agent key can. Run on the computer Peek runs on, with
// Peek's database in the environment (never on the command line), and NODE_ENV=production against the live database
// (otherwise opening it tries to migrate):
//
//   node --import tsx --env-file=<env file> scripts/team-notice.ts --file <text file> [--tenant <slug>] [--dry-run]
//   node --import tsx --env-file=<env file> scripts/team-notice.ts --show  [--tenant <slug>]
//   node --import tsx --env-file=<env file> scripts/team-notice.ts --clear [--tenant <slug>]
//
// The file is plain text (shown as written, never as HTML), with at most one line "Link: https://…". A new file is a
// new notice: everyone sees it again, and the one before is gone. It prints counts, never a name, key or address.
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db } from "../lib/db";
import { tenants } from "../lib/db/schema";
import { clearTeamNotice, noticeFromFile, seenBy, setTeamNotice, shownNotice } from "../lib/team-notice";

const args = process.argv.slice(2);
const opt = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] ?? "" : "");
const die = (m: string): never => {
  console.error(`team-notice: ${m}`);
  process.exit(1);
};

async function main() {
  const file = opt("--file");
  const modes = [!!file, args.includes("--show"), args.includes("--clear")].filter(Boolean).length;
  if (modes !== 1) die("say one of: --file <text file>, --show, --clear");
  const parsed = file ? noticeFromFile(readFileSync(file, "utf8")) : null;
  if (parsed && "problem" in parsed) die(parsed.problem);
  const d = await db();
  const slug = opt("--tenant");
  const rows = await (slug ? d.select({ id: tenants.id, settings: tenants.settings }).from(tenants).where(eq(tenants.slug, slug)) : d.select({ id: tenants.id, settings: tenants.settings }).from(tenants).limit(2));
  if (!rows[0]) die(slug ? `no company with the slug ${slug}` : "no company yet");
  if (!slug && rows.length > 1) die("more than one company: say which with --tenant <slug>");
  const t = rows[0];
  const now = shownNotice(t.settings);
  if (args.includes("--show")) {
    if (!now) {
      console.log("team-notice: no notice is up");
      process.exit(0);
    }
    const people = await seenBy(d, t.id, now.id);
    console.log(`team-notice: up since ${t.settings.teamNotice?.setAt}; seen by ${people.filter((p) => p.seenAt).length} of ${people.length}\n---\n${now.text}${now.link ? `\nLink: ${now.link}` : ""}\n---`);
    return process.exit(0);
  }
  if (args.includes("--clear")) {
    console.log(`team-notice: ${(await clearTeamNotice(d, t.id)) ? "taken down (who saw it stays recorded)" : "no notice was up"}`);
    return process.exit(0);
  }
  const n = parsed as { text: string; link?: string };
  const line = `${n.text.length} characters, ${n.text.split("\n").length} line(s), ${n.link ? "one link" : "no link"}${now ? "; replaces the notice up now" : ""}`;
  if (args.includes("--dry-run")) {
    console.log(`team-notice: would put up ${line}\n---\n${n.text}${n.link ? `\nLink: ${n.link}` : ""}\n---`);
    return process.exit(0);
  }
  const put = await setTeamNotice(d, t.id, n);
  console.log(`team-notice: put up ${line} (id ${put.id})`);
  process.exit(0);
}

main().catch((err) => die(err instanceof Error ? err.message.replace(/postgres(ql)?:\/\/\S+/g, "[address]") : String(err)));
