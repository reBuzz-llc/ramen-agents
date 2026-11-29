import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { LAUNCHD } from "./ext-launchd.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { OFF_MAC } from "./ext-keys.ts";

/** Keys a service off this Mac reads (it cannot be seen in a file here): OFF_MAC, from lib/ext-keys.ts. */

type Source = { dir: string; label: (rel: string) => string; deep: boolean; match: RegExp };

async function walk(dir: string, deep: boolean, match: RegExp, out: string[] = [], root = dir): Promise<string[]> {
  let entries: import("node:fs").Dirent[] = [];
  try {
    entries = await readdir(/*turbopackIgnore: true*/ dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith(".") || ["node_modules", "workspace", "archive", "tests", "__pycache__", "dist", "logs"].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (deep) await walk(p, deep, match, out, root);
    } else if (match.test(e.name) && !/^test_|\.test\./.test(e.name)) out.push(path.relative(root, p));
  }
  return out;
}

const g = globalThis as { __keyUsers?: { at: number; roots: string; files: { label: string; text: string }[] } };

export const PROVIDERS_FILE_LABEL = "the providers file providers.toml";

/** Every scanned file with its label and text (cached a minute). */
async function corpus(bots: string, codeRoot: string, home: string): Promise<{ label: string; text: string }[]> {
  const roots = [bots, codeRoot, home].join("\n");
  if (g.__keyUsers && g.__keyUsers.roots === roots && Date.now() - g.__keyUsers.at < 60_000) return g.__keyUsers.files;
  const sources: Source[] = [
    { dir: path.join(bots, "common-data", "configs"), deep: false, match: /\.toml$/, label: (r) => `the shared config ${r}` },
    { dir: path.join(bots, "webapp", "lib"), deep: true, match: /\.tsx?$/, label: (r) => `the dashboard (lib/${r})` },
    { dir: path.join(bots, "webapp", "app"), deep: true, match: /\.tsx?$/, label: (r) => `the dashboard (app/${r})` },
    { dir: path.join(bots, "webapp", "scripts"), deep: false, match: /\.(ts|mjs|sh|py)$/, label: (r) => `the dashboard's script ${r}` },
    { dir: path.join(bots, "validator"), deep: false, match: /\.py$/, label: (r) => `the Validator (${r})` },
    { dir: path.join(bots, "scripts"), deep: true, match: /\.(py|sh|mjs)$/, label: (r) => `the script scripts/${r}` },
    { dir: path.join(codeRoot, "src"), deep: true, match: /\.py$/, label: (r) => `the engine (src/${r})` },
    { dir: path.join(home, "Library", "LaunchAgents"), deep: false, match: new RegExp(`^${LAUNCHD.replace(/\./g, "\\.")}\\..*\\.plist$`), label: (r) => `the launchd job ${r.replace(/\.plist$/, "")}` },
  ];
  const files: { label: string; text: string }[] = [];
  for (const s of sources) {
    for (const rel of await walk(s.dir, s.deep, s.match)) {
      const text = await readFile(/*turbopackIgnore: true*/ path.join(s.dir, rel), "utf8").catch(() => "");
      if (text && !rel.endsWith("key-users.ts")) files.push({ label: s.label(rel), text }); // not this file's own examples
    }
  }
  const providers = await readFile(/*turbopackIgnore: true*/ path.join(bots, "common-data", "providers.toml"), "utf8").catch(() => "");
  if (providers) files.push({ label: PROVIDERS_FILE_LABEL, text: providers });
  // each member's own config
  const members = await readdir(/*turbopackIgnore: true*/ bots, { withFileTypes: true }).catch(() => []);
  for (const m of members) {
    if (!m.isDirectory() || m.name.startsWith(".")) continue;
    const text = await readFile(/*turbopackIgnore: true*/ path.join(bots, m.name, "config.toml"), "utf8").catch(() => "");
    if (text) files.push({ label: `${m.name}'s config`, text });
  }
  g.__keyUsers = { at: Date.now(), roots, files };
  return files;
}

export function usersIn(name: string, files: { label: string; text: string }[]): string[] {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // the file name, or the engine's helper that builds it: key_file("langsearch") -> .../keys/langsearch.key
  const re = new RegExp(`(^|[^A-Za-z0-9_-])${esc}\\.(key|json)\\b|key_file\\(\\s*["']${esc}["']\\s*\\)`);
  return [...new Set([...(OFF_MAC[name] ?? []), ...files.filter((f) => re.test(f.text)).map((f) => f.label)])];
}

export async function keyUsers(names: string[], bots: string, codeRoot: string, home: string): Promise<Map<string, string[]>> {
  const files = await corpus(bots, codeRoot, home);
  return new Map(names.map((n) => [n, usersIn(n, files)]));
}

export function inUseRefusal(name: string, users: string[]): string | null {
  return users.length ? `${name} is in use: ${users.join("; ")}. Deleting it would stop them, so it stays.` : null;
}
