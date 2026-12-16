// Run: npm test. The Keys page has one search row built from shared-state/search-health.json, which scripts/search_check.py
// writes and which probes only the local SearXNG. The row is named for that: "local web search (SearXNG)". No other search
// engine has usage data on the page, so none has a row (FreeSerp is keyless and not counted).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

// key-overview.ts imports its neighbours without an extension (the bundlers resolve it), which Node's own resolver does not:
// this hook adds ".ts" to a relative import that has none, for this test process only.
const HOOK = `
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (err && err.code === "ERR_MODULE_NOT_FOUND" && /^\\.\\.?\\//.test(specifier) && !/\\.[a-z]+$/.test(specifier)) return nextResolve(specifier + ".ts", context);
    throw err;
  }
}
`;

const ROOT = path.resolve(import.meta.dirname, "..");
const OLD_NAME = "web search (SearXNG)";
const NEW_NAME = "local web search (SearXNG)";

let home = "";
let shared = "";
const saved: Record<string, string | undefined> = {};
let keyOverview: (bots: never[], fresh?: boolean) => Promise<{ rows: Record<string, unknown>[] }>;

before(async () => {
  home = mkdtempSync(path.join(tmpdir(), "key-search-row-"));
  shared = path.join(home, "common-data", "shared-state");
  mkdirSync(shared, { recursive: true });
  mkdirSync(path.join(home, "common-data", "keys"), { recursive: true });
  // the folders the overview reads come from these variables, read when the module loads
  for (const [k, v] of Object.entries({ HOME: home, BOTS_DIR: home, BOT_CODE_ROOT: path.join(home, "code"), EXPLORER_KEYS_DIR: path.join(home, "common-data", "keys") })) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
  register(`data:text/javascript,${encodeURIComponent(HOOK)}`, import.meta.url);
  // @ts-expect-error TS5097
  ({ keyOverview } = await import("../lib/key-overview.ts"));
});

after(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(home, { recursive: true, force: true });
});

const health = (h: object) => writeFileSync(path.join(shared, "search-health.json"), JSON.stringify(h));
const stamp = (iso: string) => iso.slice(0, 16).replace("T", " ");

test("the SearXNG health check gives one row named for the local search, with the fields it always had", async () => {
  const checkedAt = new Date().toISOString();
  health({ checked_at: checkedAt, ok: true, results: 7, answered: { duckduckgo: 4, startpage: 3 }, refused: { google: "bot check" }, thin: false });
  const { rows } = await keyOverview([], true);
  assert.equal(rows.filter((r) => r.name === NEW_NAME).length, 1);
  assert.equal(rows.filter((r) => r.name === OLD_NAME).length, 0, "the old name is gone");
  assert.deepEqual(rows.find((r) => r.name === NEW_NAME), {
    name: NEW_NAME,
    file: null,
    kind: "Search",
    usedBy: ["Every bot's searches (keyless engines on this Mac)"],
    position: "",
    stoppedBy: [],
    free: "keyless, no limit of ours",
    paid: false,
    today: "7 results on the last check, 2 engines answered",
    callsToday: 0,
    tokensToday: 0,
    limitHits24h: 1,
    lastLimit: null,
    pauseMin: 15,
    available: "ready",
    note: `Answered: duckduckgo, startpage. Refused: google (bot check). Checked ${stamp(checkedAt)}`,
  });
});

test("a thin answer is limited and a check with no results is not working, under the same name", async () => {
  const checkedAt = new Date().toISOString();
  health({ checked_at: checkedAt, ok: true, results: 2, answered: { duckduckgo: 2 }, thin: true });
  let row = (await keyOverview([], true)).rows.find((r) => r.name === NEW_NAME);
  assert.equal(row?.available, "limited");
  assert.equal(row?.today, "2 results on the last check, 1 engine answered");

  health({ checked_at: checkedAt, ok: false, error: "Search returned nothing", down_since: checkedAt, refused: { google: "bot check" } });
  row = (await keyOverview([], true)).rows.find((r) => r.name === NEW_NAME);
  assert.equal(row?.available, "not working");
  assert.equal(row?.today, "no results on the last check");
  assert.equal(row?.note, `Search returned nothing (since ${stamp(checkedAt)}). Refused: google (bot check). Checked ${stamp(checkedAt)}`);
});

test("no health file, no row; and no row is named for FreeSerp, which has no usage data on the page", async () => {
  rmSync(path.join(shared, "search-health.json"), { force: true });
  let rows = (await keyOverview([], true)).rows;
  assert.equal(rows.filter((r) => /web search|searxng/i.test(String(r.name))).length, 0);
  health({ checked_at: new Date().toISOString(), ok: true, results: 3, answered: { duckduckgo: 3 } });
  rows = (await keyOverview([], true)).rows;
  assert.equal(rows.filter((r) => /freeserp/i.test(String(r.name))).length, 0);
  assert.deepEqual(rows.filter((r) => r.kind === "Search").map((r) => r.name), [NEW_NAME]);
});

test("no page or library file still names the row without \"local\"", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      if (e.isDirectory()) walk(path.join(dir, e.name));
      else if (/\.tsx?$/.test(e.name)) files.push(path.join(dir, e.name));
    }
  };
  walk(path.join(ROOT, "lib"));
  walk(path.join(ROOT, "app"));
  const old = new RegExp(`(?<!local )${OLD_NAME.replace(/[()]/g, "\\$&")}`);
  assert.deepEqual(
    files.filter((f) => old.test(readFileSync(f, "utf8"))).map((f) => path.relative(ROOT, f)),
    [],
  );
});
