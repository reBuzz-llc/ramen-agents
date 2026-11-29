import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { VerdictFile } from "../lib/provider-finds";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { markedStatus } from "../lib/key-mark-status.ts";
// @ts-expect-error TS5097 -- as above
import { SET_ON_DASHBOARD, withMark, withNoKeyMark, withoutFindMark } from "../lib/provider-finds.ts";

const EMPTY: VerdictFile = { version: 1, providers: [], tests: {} };
const NOW = new Date("2026-11-23T12:00:30Z");
const row = { slug: "newprov", name: "newprov", kind: "model" as const };
const ok = (x: VerdictFile | string) => x as VerdictFile;
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("the mark is the non-public one, with its reason optional and its by-line honest", () => {
  const [v] = ok(withNoKeyMark(EMPTY, row, new Set(), "  needs   a card ", NOW)).providers;
  assert.deepEqual([v.verdict, v.by, v.note, v.public_note, v.decided_at], ["rejected", SET_ON_DASHBOARD, "needs a card", false, "2026-11-23T12:00:30"]);
  assert.equal(ok(withNoKeyMark(EMPTY, row, new Set(), "", NOW)).providers[0].note, "");
  assert.notEqual(markedStatus("no key", v.verdict), null);
});

test("a provider with a key, or with a mark already, is refused, so the owner's mark and its public tick stay", () => {
  assert.match(withNoKeyMark(EMPTY, row, new Set(["newprov"]), "", NOW) as string, /key on file/);
  const owners = ok(withMark(EMPTY, { name: "newprov", slug: "newprov", verdict: "unusable", note: "their reason", publicNote: true }, NOW));
  assert.match(withNoKeyMark(owners, row, new Set(), "", NOW) as string, /already has a mark/);
  assert.equal(owners.providers[0].public_note, true);
});

test("Undo takes back this mark and never the owner's", () => {
  const set = ok(withNoKeyMark(EMPTY, row, new Set(), "too small", NOW));
  assert.equal(ok(withoutFindMark(set, "newprov", "newprov")).providers.length, 0);
  const owners = ok(withMark(EMPTY, { name: "newprov", slug: "newprov", verdict: "unusable", note: "their reason" }, NOW));
  assert.match(withoutFindMark(owners, "newprov", "newprov") as string, /only a mark set on this tab/);
});

test("a marked no-key row moves to its group and stops inviting a key", () => {
  const v = read("app/settings/providers/key-overview-view.tsx");
  assert.match(v, /idle = rows\.filter\(\(r\) => r\.available === "unused" \|\| \(r\.available === "no key" && !isMarked\(r\)\)\)/);
  assert.match(v, /r\.available === "no key" && markedStatus\(r\.available, markFor\(r\.name, marks\)\?\.verdict\)\) return null/);
  const a = read("app/settings/providers/key-row-actions.tsx");
  const marked = a.slice(a.indexOf('if (addOnly && mark && mark.verdict !== "usable")'), a.indexOf("  if (addOnly)\n"));
  assert.ok(marked.length > 200);
  assert.doesNotMatch(marked, /Add key|savePasted/);
  assert.match(marked, /quickMark\(mark\) \? \(\s*<button[\s\S]*Undo/);
});

test("the route reads the key list itself and writes through the same lock", () => {
  const r = read("app/api/provider-finds/route.ts");
  const part = r.slice(r.indexOf('b.action === "mark-no-key"'), r.indexOf('b.action === "undo-unusable"'));
  assert.match(part, /const keys = await keyNames\(\)/);
  assert.match(part, /changeVerdicts\(VERDICTS\(\), \(f\) => withNoKeyMark/);
  assert.doesNotMatch(part, /saveKey|unlink|rename|web-bots/);
});
