import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { personaSections } from "./ceo-changes.ts";

const BOTS = process.env.BOTS_DIR ?? path.join(process.env.HOME ?? "", "bots");
const SHOW = 4; // lines shown each way
const CLIP = 220;

export type PersonaChange = {
  removed: string[];
  added: string[];
  more: number; // changed lines not shown
  commit: { hash: string; at: string; subject: string } | null;
  suggest: "keep" | "look";
  why: string;
};

const clip = (s: string) => (s.length > CLIP ? `${s.slice(0, CLIP - 1).trimEnd()}…` : s);
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

/** Pure: the lines in one text and not the other (whitespace-insensitive, order kept, blank lines ignored). */
export function lineChanges(before: string, now: string): { removed: string[]; added: string[] } {
  const a = before.split("\n").map(norm).filter(Boolean);
  const b = now.split("\n").map(norm).filter(Boolean);
  const inA = new Set(a), inB = new Set(b);
  return { removed: a.filter((l) => !inB.has(l)), added: b.filter((l) => !inA.has(l)) };
}

export function changedAt(itemTs: string, title: string): string {
  const hm = /\bat (\d{2}:\d{2})\b/.exec(title)?.[1];
  const day = itemTs.slice(0, 10);
  if (!hm || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return itemTs.slice(0, 16);
  if (hm > itemTs.slice(11, 16) && itemTs.length >= 16) {
    const d = new Date(`${day}T12:00:00`);
    d.setDate(d.getDate() - 1);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${hm}`;
  }
  return `${day}T${hm}`;
}

export function suggestionOf(commit: PersonaChange["commit"]): Pick<PersonaChange, "suggest" | "why"> {
  if (!commit) return { suggest: "look", why: "no commit in the Team's history wrote this wording: it may be an edit by hand. Read it before you keep it." };
  const queue = /\b[Qq]ueue (\d+[a-z]?)/.exec(commit.subject)?.[1];
  return { suggest: "keep", why: `made by ${queue ? `queue ${queue}` : "a commit"} in the Team's own work (${commit.hash}, ${commit.at}); Revert would undo it.` };
}

type Git = (args: string[]) => Promise<string>;
const realGit: Git = (args) =>
  new Promise((resolve) => execFile("git", ["-C", BOTS, ...args], { timeout: 8000, maxBuffer: 4 << 20 }, (err, out) => resolve(err ? "" : String(out))));

/** The commit that wrote the new wording: of the commits that touched the member's persona.md from a day before to six
 *  hours after the change, the nearest one whose patch adds one of the new lines; else null. */
export async function commitFor(bot: string, at: string, added: string[], git: Git = realGit): Promise<PersonaChange["commit"]> {
  const t = new Date(at);
  if (isNaN(+t) || !added.length) return null;
  const iso = (d: Date) => d.toISOString();
  const out = await git(["log", `--since=${iso(new Date(+t - 24 * 3600e3))}`, `--until=${iso(new Date(+t + 6 * 3600e3))}`, "--format=%x1e%h\t%ad\t%s", "--date=format:%m-%d %H:%M", "-p", "--", `${bot}/persona.md`]);
  const probes = added.map((l) => l.slice(0, 60));
  const hits: { hash: string; at: string; subject: string }[] = [];
  // one chunk per commit: git's record separator before each header (a patch's own "@@" lines stay inside it)
  for (const chunk of out.split("\x1e").filter(Boolean)) {
    const [head, ...patch] = chunk.split("\n");
    const [hash, when, subject] = (head ?? "").split("\t");
    if (!hash || !subject) continue;
    const plus = patch.filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => norm(l.slice(1)));
    if (probes.some((p) => plus.some((l) => l.includes(p)))) hits.push({ hash, at: when, subject: clip(subject) });
  }
  return hits[0] ?? null; // git log is newest first: the latest that wrote it
}

/** Everything the item shows for one persona change. */
export async function personaChange(item: { ts: string; title: string; persona: { bot: string; section: string; before: string } }, o: { bots?: string; git?: Git } = {}): Promise<PersonaChange> {
  const bots = o.bots ?? BOTS;
  const text = await readFile(/*turbopackIgnore: true*/ path.join(bots, item.persona.bot, "persona.md"), "utf8").catch(() => "");
  const hit = personaSections(text).find(([name]: [string, number, number]) => name === item.persona.section);
  const now = hit ? text.slice(hit[1], hit[2]) : "";
  const { removed, added } = lineChanges(item.persona.before, now);
  const commit = hit ? await commitFor(item.persona.bot, changedAt(item.ts, item.title), added, o.git) : null;
  return {
    removed: removed.slice(0, SHOW).map(clip),
    added: added.slice(0, SHOW).map(clip),
    more: Math.max(0, removed.length - SHOW) + Math.max(0, added.length - SHOW),
    commit,
    ...(hit ? suggestionOf(commit) : { suggest: "look" as const, why: "the section is no longer in its persona; Revert would put it back." }),
  };
}
