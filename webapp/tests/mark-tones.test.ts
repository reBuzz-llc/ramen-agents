import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { markTone, notAnswering } from "../lib/provider-models.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("each mark's tone", () => {
  assert.equal(markTone("usable", false), "good");
  assert.equal(markTone("unusable", false), "bad");
  assert.equal(markTone("rejected", true), "bad", "the owner's quick mark on the Find tab is the owner's unusable");
  assert.equal(markTone("rejected", false), "warn", "a session's mark does not read as the owner's");
});

test("a usable provider not answering now, matched by key name or name; the mark itself is untouched", () => {
  const openrouter = { verdict: "usable", name: "OpenRouter", slug: "openrouter" };
  assert.equal(notAnswering(openrouter, ["openrouter", "groq"]), true);
  assert.equal(notAnswering(openrouter, ["groq"]), false);
  assert.equal(notAnswering({ verdict: "usable", name: "Google Gemini (AI Studio)", slug: "gemini" }, ["gemini"]), true);
  assert.equal(notAnswering({ verdict: "unusable", name: "OpenRouter", slug: "openrouter" }, ["openrouter"]), false, "only a usable mark");
  assert.equal(openrouter.verdict, "usable");
});

test("every unusable badge and dot is red; the not-answering badge amber; the route says which keys are down", () => {
  const v = read("app/settings/providers/finds-view.tsx");
  assert.doesNotMatch(v, /<Badge tone="muted">unusable<\/Badge>/);
  assert.match(v, /<Badge tone=\{markTone\(v\.verdict, fromTab\)\}>/);
  assert.match(v, /<Badge tone=\{markTone\("unusable", false\)\}>unusable<\/Badge>/);
  assert.match(v, /\{notAnswering\(v, down\) \? \(\s*<span data-not-answering>\s*<Badge tone="warn">not answering<\/Badge>/);
  const o = read("app/settings/providers/key-overview-view.tsx");
  assert.doesNotMatch(o, /marked \? "bg-sys-gray"/);
  assert.match(o, /const markDot = mark && markTone\(mark\.verdict, quickMark\(mark\)\) === "bad" \? "bg-sys-red" : "bg-sys-orange";/);
  assert.match(read("app/api/provider-finds/route.ts"), /const down = \(overview\?\.rows \?\? \[\]\)\.filter\(\(r\) => r\.available === "not working"\)\.map\(\(r\) => r\.name\);/);
});
