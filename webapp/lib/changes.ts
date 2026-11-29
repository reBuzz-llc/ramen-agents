import { readFile } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { promisify } from "node:util";
import { BOTS_DIR } from "./bots";
import { localIso } from "./local-time";
import { engineMarkers, restartLogMarkers, restartMarkers, withoutLogged, type Marker } from "./checks";

export type Change = { at: string; by: string; bots: string[]; area: string; what: string; why: string };

const FILE = path.join(BOTS_DIR, "common-data", "knowledge", "changes.jsonl");

export async function readChanges(days = 14): Promise<Change[]> {
  let text = "";
  try {
    text = await readFile(/*turbopackIgnore: true*/ FILE, "utf8");
  } catch {
    return [];
  }
  const d = new Date(Date.now() - days * 86400e3);
  const since = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const out: Change[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as Partial<Change>;
      const at = String(r.at ?? "");
      if (at.slice(0, 10) < since) continue;
      out.push({
        at,
        by: String(r.by ?? ""),
        bots: Array.isArray(r.bots) ? r.bots.map(String) : ["*"],
        area: String(r.area ?? ""),
        what: String(r.what ?? "").slice(0, 240),
        why: String(r.why ?? "").slice(0, 240),
      });
    } catch {
      /* a torn line */
    }
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : -1));
}

const ENGINE = process.env.BOT_CODE_ROOT ?? path.join(homedir(), "Projects", "bot");
const TICK = path.join(BOTS_DIR, "common-data", "shared-state", "tick-report.json");
const RESTARTS = path.join(BOTS_DIR, "common-data", "shared-state", "restarts.jsonl");
const CONTROLS = path.join(BOTS_DIR, "common-data", "shared-state", "owner-controls.jsonl");

export async function readMarkers(days = 14): Promise<Marker[]> {
  const since = localIso(Date.now() - days * 86400e3).slice(0, 19);
  const [notes, engine, tickText, restarts, controls] = await Promise.all([
    readChanges(days),
    promisify(execFile)("git", ["-C", ENGINE, "log", `--since=${days}.days`, "--pretty=%cI|%h|%s"], { timeout: 5000, maxBuffer: 4 * 1024 * 1024 })
      .then((r) => engineMarkers(r.stdout))
      .catch(() => [] as Marker[]),
    readFile(/*turbopackIgnore: true*/ TICK, "utf8").catch(() => ""),
    readFile(/*turbopackIgnore: true*/ RESTARTS, "utf8").catch(() => ""),
    readFile(/*turbopackIgnore: true*/ CONTROLS, "utf8").catch(() => ""),
  ]);
  let tickJson: unknown = null;
  try {
    tickJson = tickText ? JSON.parse(tickText) : null;
  } catch {
    tickJson = null;
  }
  const names: Record<string, string> = {};
  for (const f of (tickJson as { fleet?: { slug?: unknown; name?: unknown }[] } | null)?.fleet ?? []) if (typeof f.slug === "string" && typeof f.name === "string") names[f.slug] = f.name;
  const logged = restartLogMarkers(restarts, controls, names, since);
  const tick = withoutLogged(restartMarkers(tickJson), logged);
  const fromNotes: Marker[] = notes.map((c) => ({ at: c.at, by: c.by, bots: c.bots, kind: "note", what: c.what }));
  return [...fromNotes, ...engine, ...logged, ...tick].sort((a, b) => (a.at < b.at ? 1 : -1));
}
