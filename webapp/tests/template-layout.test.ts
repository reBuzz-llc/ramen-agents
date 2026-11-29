import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { templateQuestion } from "../lib/decision-outcomes.ts";

test("the question names whose template, the channel and the leads it is for", () => {
  assert.equal(templateQuestion({ by: "Jordan", channel: "whatsapp", count: 45, group: "Basic Site" }), "Use Jordan's WhatsApp template for the 45 Basic Site leads?");
  assert.equal(templateQuestion({ by: "", channel: "email", count: 0, group: "SMB Website Care Retainer" }), "Use this email template for the SMB Website Care Retainer leads?");
  assert.equal(templateQuestion({ by: "Casey", channel: "", count: 0, group: "" }), "Use Casey's template for this group?");
});

test("each answer under its own text: the draft with Don't use it, the template with Use this template; texts start shown", () => {
  const ui = readFileSync(new URL("../app/decision-actions.tsx", import.meta.url), "utf8");
  const pairs = ui.slice(ui.indexOf("export function TemplatePairs"));
  assert.match(pairs, /useState\(true\)/, "the texts start shown");
  assert.match(pairs, /aria-expanded=\{shown\}/);
  // phone order before, Don't use it, after, Use this template; from 640 px the texts side by side and the answers under them
  const order = [...pairs.matchAll(/\{(text|button)\(([^,]+),[^"]*"(order-\d sm:order-\d)"/g)].map((m) => [m[2].trim(), m[3]]);
  assert.deepEqual(order, [
    ["beforeLabel", "order-1 sm:order-1"],
    ['outcomes.find((o) => o.value === "Decline")', "order-2 sm:order-3"],
    ["afterLabel", "order-3 sm:order-2"],
    ['outcomes.find((o) => o.value === "Approve")', "order-4 sm:order-4"],
  ]);
  assert.match(pairs, /<div className="grid gap-2 sm:grid-cols-2">/);
  assert.ok(!/max-h-48/.test(pairs), "the short scroll box is gone");
  const page = readFileSync(new URL("../app/owner-decisions.tsx", import.meta.url), "utf8");
  const detail = page.slice(page.indexOf("function TemplateDetail"));
  assert.match(detail, /beforeLabel=\{`Before: the Writer's draft/);
  assert.match(detail, /After: \{who\} template/);
  assert.ok(!/Compare with the Writer|data-template-texts/.test(page), "the panel and folded draft are gone");
  assert.ok(detail.indexOf("data-template-question") < detail.indexOf("<TemplatePairs"), "the question stays above both pairs");
});

test("every other kind keeps the order, the accept column first", () => {
  const ui = readFileSync(new URL("../app/decision-actions.tsx", import.meta.url), "utf8");
  const cols = ui.slice(ui.indexOf("export function AnswerColumns"), ui.indexOf("export function SeenButton"));
  assert.match(cols, /answers\.map\(\(o, i\) =>/);
  assert.match(cols, /buttonClass\(i === 0 \? "prominent" : "gray", "sm"\)/);
  const page = readFileSync(new URL("../app/owner-decisions.tsx", import.meta.url), "utf8");
  const block = page.slice(page.indexOf("const answerBlock"), page.indexOf("const body = ("));
  assert.equal((block.match(/<TemplatePairs|<TemplateDetail/g) ?? []).length, 1, "only the template branch uses the pairs");
});
