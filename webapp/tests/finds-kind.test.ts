import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error TS5097
import { kindOf, parseFinds } from "../lib/provider-finds.ts";

const WEBAPP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MD = `## Groq Cloud
Found 2026-09-17 (key: common-data/keys/groq.key)
- **Kind:** model provider
- **Endpoint:** https://api.groq.com/openai/v1
Fast free inference.

## Exa
Found 2026-11-10
- **Kind:** tool
- **Endpoint:** https://api.exa.ai
Search.

## Rewind.ai
Found 2026-11-06
- **Kind:** no API found
- **Endpoint:** https://rewind.ai
A desktop app.

## Old Find
Found 2026-10-01
- **Endpoint:** https://api.old.example/v1
`;

test("the Kind line is read; a find without one is read as before", () => {
  assert.deepEqual(parseFinds(MD).map((f: { name: string; kind?: string }) => [f.name, f.kind]), [["Groq Cloud", "model"], ["Exa", "tool"], ["Rewind.ai", "none"], ["Old Find", ""]]);
  assert.deepEqual(["Model provider", "LLM inference", "Search tool", "email verification", "No API found", "none", ""].map(kindOf), ["model", "model", "tool", "tool", "none", "none", ""]);
  assert.ok(!parseFinds(MD)[1].why.includes("Kind"), "the Kind line is not part of the why");
});

test("the card shows the kind; a model provider (or a find with no Kind yet) offers Test and Load models, a tool never, a no-API find once its address was entered", () => {
  const view = readFileSync(path.join(WEBAPP, "app/settings/providers/finds-view.tsx"), "utf8");
  assert.match(view, /const testable = !f\.kind \|\| f\.kind === "model" \|\| \(f\.kind === "none" && !!f\.correction\);/);
  assert.match(view, /\) : get && f\.kind !== "none" \? \(/, "Get a key for a model provider or a tool, never for a page with no API");
  assert.match(view, /\{testable \? \(\s*<details className="mt-2" data-add-key="model">/, "Test and Load models only when testable");
  assert.match(view, /data-add-key=\{f\.kind === "tool" \? "tool" : "none"\}/, "the other cards save a key and offer no test");
  const tool = view.slice(view.indexOf('data-add-key={f.kind === "tool"'));
  assert.doesNotMatch(tool.slice(0, tool.indexOf("</details>")), /run\("test"\)|run\("real"\)|loadModels/, "no Test, Real test or Load models outside the model card");
  const words = readFileSync(path.join(WEBAPP, "lib/provider-models.ts"), "utf8");
  assert.match(words, /NO_API_NOTE = "No API found by the Scout: it found no programmatic way in\."/);
  assert.match(words, /TOOL_KEY_LINE = "Saved for when a member is wired to use this tool; a key alone does nothing yet\."/);
  assert.match(view, /KIND_LABEL: Record<string, string> = \{ model: "model provider", tool: "tool", none: "no API found" \}/);
  // and the route refuses a model question for a tool, whatever the page sends
  const route = readFileSync(path.join(WEBAPP, "app/api/provider-finds/route.ts"), "utf8");
  assert.match(route, /const isModel = !find \|\| asksAsModel\(find, corrected\);\s*\n\s*if \(!isModel\) return Response\.json\(\{ error: NOT_A_MODEL \}/);
});
