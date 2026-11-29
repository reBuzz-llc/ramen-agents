import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097
import { filterGlossary, parseGlossary } from "../lib/glossary.ts";

const RAW = {
  _note: "kept in this file", updated: "2026-11-12",
  sections: [
    { title: "The engine", items: [{ term: "Ramen", what: "the engine every agent runs on (was its old name)", since: "2026-11-12" }, { term: "", what: "no term" }] },
    { title: "Rhythms", items: [{ term: "the tick", what: "the Validator's report every 10 to 30 minutes" }, { term: "Café hour", what: "a made-up entry with an accent" }] },
    { title: "Empty", items: [] },
    "junk",
  ],
};

test("the file's sections, malformed parts left out; no file is empty", async () => {
  const g = parseGlossary(RAW);
  assert.equal(g.updated, "2026-11-12");
  assert.deepEqual(g.sections.map((s: { title: string; items: unknown[] }) => [s.title, s.items.length]), [["The engine", 1], ["Rhythms", 2]]);
  assert.equal(g.sections[1].items[0].since, "");
  assert.deepEqual(parseGlossary(null), { updated: "", sections: [] });
  const file = path.join(await mkdtemp(path.join(tmpdir(), "g-")), "glossary.json");
  await writeFile(file, JSON.stringify(RAW));
  assert.equal(parseGlossary(JSON.parse(await readFile(file, "utf8"))).sections.length, 2);
});

test("the search: every word in the term, meaning or section title, across sections, accents folded", () => {
  const s = parseGlossary(RAW).sections;
  assert.equal(filterGlossary(s, "  ").length, 2);
  assert.deepEqual(filterGlossary(s, "old name").map((x: { title: string }) => x.title), ["The engine"]);
  assert.deepEqual(filterGlossary(s, "validator report").flatMap((x: { items: { term: string }[] }) => x.items.map((i) => i.term)), ["the tick"]);
  assert.deepEqual(filterGlossary(s, "cafe").flatMap((x: { items: { term: string }[] }) => x.items.map((i) => i.term)), ["Café hour"]);
  assert.deepEqual(filterGlossary(s, "rhythms tick").flatMap((x: { items: { term: string }[] }) => x.items.map((i) => i.term)), ["the tick"]);
  assert.deepEqual(filterGlossary(s, "nothing-like-this"), []);
});

// @ts-expect-error TS5097
import { daysSince, splitOpen } from "../lib/glossary.ts";
import { readFileSync } from "node:fs";

test("a long text is shown whole, never cut", () => {
  const long = "word ".repeat(400).trim();
  const g = parseGlossary({ sections: [{ title: "T", items: [{ term: "x", what: long, since: "2026-11-20" }] }] });
  assert.equal(g.sections[0].items[0].what, long);
});

test("the open questions (no since) apart and last; the entries counted without them", () => {
  const { entries, open } = splitOpen(parseGlossary(RAW).sections);
  assert.deepEqual(entries.map((s: { title: string; items: unknown[] }) => [s.title, s.items.length]), [["The engine", 1]]);
  assert.deepEqual(open.map((i: { term: string }) => i.term), ["the tick", "Café hour"]);
});

test("the file's age in whole local days; nothing without a date", () => {
  const now = new Date(2026, 10, 20, 23, 30).getTime();
  assert.equal(daysSince("2026-11-15", now), 5);
  assert.equal(daysSince("2026-11-20", now), 0);
  assert.equal(daysSince("", now), null);
});

test("the search box sticks below the fixed toolbar, never under it", () => {
  const view = readFileSync(new URL("../app/settings/glossary/glossary-view.tsx", import.meta.url), "utf8");
  assert.match(view, /sticky top-\[calc\(env\(safe-area-inset-top\)\+3\.875rem\)\]/);
  assert.doesNotMatch(view, /sticky top-2\b/);
});

test("the install's glossary file parses, every section has terms, and it names the members and Peek", async () => {
  const shipped = parseGlossary(JSON.parse(await readFile(path.join(import.meta.dirname, "..", "..", "common-data", "glossary.json"), "utf8")));
  assert.ok(shipped.sections.length >= 3 && shipped.sections.every((s: { items: unknown[] }) => s.items.length > 0));
  const terms: string[] = shipped.sections.flatMap((s: { items: { term: string }[] }) => s.items.map((i) => i.term));
  for (const m of ["The CEO", "Lead Gen", "Package Designer", "Research Analyst", "Scout", "Validator", "Peek"]) assert.ok(terms.some((t) => t === m || t.startsWith(`${m} (`) || t.endsWith(`(${m})`)), m);
});

