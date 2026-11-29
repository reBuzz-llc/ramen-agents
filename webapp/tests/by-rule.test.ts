import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { againOf, KEEP_LINE, UNDO_LINE } from "../lib/decision-again.ts";
// @ts-expect-error TS5097 -- as above
import { decide, parseItems, partition } from "../lib/owner-decisions.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const NOW = new Date(2026, 10, 24, 21, 0, 0).getTime();
const item = (o: Record<string, unknown> = {}) => ({
  id: "tpl-1", kind: "template", status: "decided", choice: "Approve", since: "2026-11-24", decided_at: "2026-11-24T09:00:00", title: "New email template from Jordan: use it?",
  by_rule: true, undo_until: "2026-12-01T09:00:00", note: "Applied by rule: passes every writing rule",
  replaces: { id: "tpl-0", text: "Hi {name}, we build simple sites" }, template: { channel: "email", group: "no-site restaurants", template: "Hello {name}", failed_rules: [], status: "approved" }, ...o,
});
const one = (o: Record<string, unknown> = {}) => parseItems(JSON.stringify({ items: [item(o)] }))[0];

test("the item reads as applied by rule, with its week and what it replaced", () => {
  const d = one();
  assert.deepEqual([d.byRule, d.undoUntil, d.undoneAt, d.revertedAt, d.replaces], [true, "2026-12-01T09:00:00", "", "", { id: "tpl-0", text: "Hi {name}, we build simple sites" }]);
  assert.equal(one({ kind: "", template: undefined }).byRule, false, "only a template can be applied by rule");
});

test("Undo for a week, Keep it before the Validator's sweep, final once reverted", () => {
  const a = againOf(one(), NOW);
  assert.equal(a.kind, "on");
  assert.deepEqual(a.kind === "on" ? a.answers?.map((o: { value: string; label: string }) => [o.value, o.label]) : null, [["Decline", "Undo"]]);
  assert.equal(a.kind === "on" ? a.line : "", UNDO_LINE);
  assert.match(UNDO_LINE, /puts back the template this one replaced \(or the Writer's neutral wording\), takes its leads off the redo list/);
  const late = againOf(one(), new Date(2026, 11, 1, 9, 0, 0).getTime());
  assert.deepEqual(late, { kind: "off", why: "Applied by rule on Nov 24; the week to undo it ended on Dec 1." });
  const undone = againOf(one({ choice: "Decline", undone_at: "2026-11-24T10:00:00" }), NOW);
  assert.deepEqual(undone.kind === "on" ? [undone.answers?.map((o: { value: string; label: string }) => [o.value, o.label]), undone.line] : null, [[["Approve", "Keep it"]], KEEP_LINE]);
  assert.deepEqual(againOf(one({ choice: "Decline", undone_at: "2026-11-24T10:00:00", reverted_at: "2026-11-24T10:20:00" }), NOW), { kind: "off", why: "Undone, Nov 24 10:20." });
});

test("Undo writes the Decline as a second answer with undone_at; Keep it clears it; after the week Undo is refused", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "by-rule-"));
  const files = { items: path.join(dir, "d.json"), log: path.join(dir, "d.jsonl") };
  await writeFile(files.items, JSON.stringify({ items: [item()] }));
  const r = await decide("tpl-1", { kind: "choose", choice: "Decline" }, "Undone on the Work plan page", { files, now: NOW, again: true });
  assert.equal(r.ok, true);
  let rec = JSON.parse(await readFile(files.items, "utf8")).items[0];
  assert.deepEqual([rec.choice, rec.undone_at, rec.earlier.at(-1).choice], ["Decline", "2026-11-24T21:00:00", "Approve"]);
  assert.equal((await decide("tpl-1", { kind: "choose", choice: "Approve" }, "Kept", { files, now: NOW + 60e3, again: true })).ok, true);
  rec = JSON.parse(await readFile(files.items, "utf8")).items[0];
  assert.deepEqual([rec.choice, rec.undone_at], ["Approve", undefined]);
  const late = await decide("tpl-1", { kind: "choose", choice: "Decline" }, "", { files, now: new Date(2026, 11, 2).getTime(), again: true });
  assert.equal(late.ok, false);
});

test("the box leaves applied-by-rule items out; the Work plan page lists them with Undo and what comes back", () => {
  const box = read("app/owner-decisions.tsx");
  assert.match(box, /const decided = all\.filter\(\(d\) => !d\.byRule\);/);
  assert.match(box, /href="\/work-plan#by-rule"/);
  const off = read("app/off-box.tsx");
  assert.match(off, /<section id="by-rule"/);
  assert.match(off, /const byRule = decided\.filter\(\(d\) => d\.byRule\);/);
  assert.match(off, /<UndoByRule id=\{d\.id\} keep=\{d\.choice === "Decline"\} \/>/);
  assert.match(off, /What comes back: \$\{d\.replaces\.text \? `“\$\{d\.replaces\.text\}”` : "the Writer's neutral wording"\}/);
  assert.equal(partition(parseItems(JSON.stringify({ items: [item()] })), NOW).open.length, 0, "never open: never asked");
});
