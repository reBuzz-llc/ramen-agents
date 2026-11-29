import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-ignore TS5097
import { parseReport } from "../lib/report-md.ts";
// @ts-ignore TS5097
import { ageOf, attentionItems, cleanupSummary, isEmptyReport, laneLists, loggedColumns, modelParts, quietLine, reportTime, sinceLabels } from "../lib/reports-view.ts";

const NOW = new Date(2026, 10, 21, 12, 0).getTime();

test("the counts say since when; without the field, today's labels and note stay", () => {
  assert.deepEqual(sinceLabels("2026-11-04"), { sent: "Sent since Nov 4", replies: "Replies since Nov 4", keepNote: false });
  for (const v of [undefined, null, "", "soon", "2026-13-04", 20261104]) assert.deepEqual(sinceLabels(v), { sent: "Sent this week", replies: "Replies this week", keepNote: true });
});

test("how old a section is", () => {
  assert.deepEqual(ageOf("2026-11-21T01:09:26", NOW), { asOf: "as of Nov 21, 01:09", old: "" });
  assert.deepEqual(ageOf("2026-11-21 01:09", NOW), { asOf: "as of Nov 21, 01:09", old: "" });
  assert.equal(ageOf("2026-11-20T12:01:00", NOW)?.old, "", "just under 24 hours");
  assert.equal(ageOf("2026-11-20T12:00:00", NOW)?.old, "1 day old");
  assert.deepEqual(ageOf("2026-10-31", NOW), { asOf: "as of Oct 31", old: "21 days old" });
  for (const v of [undefined, "", "not a time", "2026-02-30"]) assert.equal(ageOf(v, NOW), null);
});

test("the time in a report's first heading", () => {
  assert.equal(reportTime("# Refusal report, 24 h to 2026-11-21 01:09 (Validator)\n\n## 2026-01-01"), "2026-11-21 01:09");
  assert.equal(reportTime("# Clean-up inventory (2026-10-31)\n"), "2026-10-31");
  assert.equal(reportTime("No heading 2026-11-21\n"), "");
});

test("the clean-up line counts its tables' rows", () => {
  const md = "# Clean-up inventory (2026-10-31)\n\nIntro.\n\n| Item | Verdict |\n|---|---|\n| a | keep |\n| b | remove |\n\n## More\n\n- not an item\n\n| File | Verdict |\n|---|---|\n| c | keep |\n";
  assert.equal(cleanupSummary(md, parseReport(md)), "Clean-up inventory (Oct 31): 3 items");
  const one = "# Inventory\n\n| Item |\n|---|\n| a |\n";
  assert.equal(cleanupSummary(one, parseReport(one)), "Clean-up inventory: 1 item");
});

test("only a report whose finding is None. is empty", () => {
  const none = "# Near-duplicate packages (2026-11-21 01:09, Validator)\n\nEach group is one offer.\n\nNone.\n";
  assert.equal(isEmptyReport(parseReport(none)), true);
  assert.equal(isEmptyReport(parseReport("# R\n\nNone.\n\n- a real line\n")), false);
  assert.equal(isEmptyReport(parseReport("# R\n\nNone.\n\n| A |\n|---|\n| 1 |\n")), false);
  assert.equal(isEmptyReport(parseReport("# R\n\nNone of these merged.\n")), false);
});

test("page: the clean-up is closed by default, a link to it opens it, and every word of it stays", () => {
  const page = readFileSync(new URL("../app/settings/reports/page.tsx", import.meta.url), "utf8");
  const part = page.slice(page.indexOf('id="cleanup"'), page.indexOf("</section>", page.indexOf('id="cleanup"')));
  assert.match(part, /<details id="cleanup-details"/);
  assert.ok(!/<details[^>]*\bopen\b/.test(part), "closed by default");
  assert.match(part, /<OpenOnHash hash="cleanup" target="cleanup-details" \/>/);
  assert.match(part, /<Report blocks=\{cleanupBlocks\} \/>/);
  assert.match(page, /isEmptyReport\(dupeBlocks\)/);
});

const REFUSALS = "# Refusal report, 24 h to 2026-11-21 01:09 (Validator)\n\n| Bot | Actions | Refused | Share | Accepted outputs |\n|---|---|---|---|---|\n| scout | 137 | 26 | 19% | 5 |\n| the-ceo | 543 | 315 | 58% | 75 |\n| halfway | 10 | 5 | 50% | 1 |\n| almost | 10 | 4 | 49% | 1 |\n\n## example-member\n\n- LOOP: site on 'A test place' refused 120 times\n- 3 x an ordinary refusal\n\n## the-ceo\n\n- LOOP: message on 'Validator' refused 21 times\n";
const PROVIDERS = [{ host: "a", label: "Good", ok: true, dot: true }, { host: "b", label: "Bad", ok: false, dot: true }, { host: "c", label: "No health", ok: null, dot: true }, { host: "d", label: "Side", ok: false, dot: false }];

test("the strip's three triggers, each to its section", () => {
  const items = attentionItems(parseReport(REFUSALS), PROVIDERS);
  assert.deepEqual(items.map((i: { text: string }) => i.text), ["the-ceo: 58% refused", "halfway: 50% refused", "example-member: site on 'A test place' refused 120 times", "the-ceo: message on 'Validator' refused 21 times", "Bad: failing"]);
  assert.deepEqual([...new Set(items.map((i: { href: string }) => i.href))], ["#refusals", "#team"]);
  assert.equal(new Set(items.map((i: { key: string }) => i.key)).size, items.length);
});

test("the quiet line never vouches for a report that is old or missing", () => {
  assert.deepEqual(attentionItems(parseReport("# R\n\n| Bot | Share |\n|---|---|\n| a | 10% |\n"), []), []);
  assert.equal(quietLine(true, ""), "Nothing needs you right now");
  assert.equal(quietLine(true, "3 days old"), "Nothing in the last report (3 days old)");
  assert.equal(quietLine(false, ""), "No refusal report to read yet");
});

test("one list per lane, each row's share of its lane", () => {
  const l = laneLists([{ lane: "quality", model: "g/one", calls: 30 }, { lane: "quality", model: "z/two", calls: 10 }, { lane: "bulk", model: "z/two", calls: 5 }]);
  assert.deepEqual(l.map((x: { label: string; total: number }) => [x.label, x.total]), [["Quality", 40], ["Bulk", 5]]);
  assert.deepEqual(l[0].rows.map((r: { short: string; share: number }) => [r.short, r.share]), [["one", 0.75], ["two", 0.25]]);
  assert.equal(l[1].rows[0].share, 1);
  assert.deepEqual(laneLists([]), []);
});

test("the model after its provider", () => {
  assert.deepEqual(modelParts("api.z.ai/glm-4.5-flash"), { short: "glm-4.5-flash", provider: "api.z.ai" });
  assert.deepEqual(modelParts("openrouter.ai/nvidia/nemotron:free"), { short: "nvidia/nemotron:free", provider: "openrouter.ai" });
  assert.deepEqual(modelParts("plain-model"), { short: "plain-model", provider: "" });
});

test("a column shows only when a row has a value", () => {
  const none = { judgeYes: null, judgeNo: null, disagree: null, redoRate: null };
  assert.deepEqual(loggedColumns([none, none]), { judge: false, disagree: false, redo: false, hiddenLine: "Judge, second-opinion and redo columns appear once their sources log the model." });
  const c = loggedColumns([none, { ...none, judgeNo: 0, redoRate: 0 }]);
  assert.deepEqual([c.judge, c.disagree, c.redo], [true, false, true], "a real 0 is a value");
  assert.equal(c.hiddenLine, "Second-opinion column appears once its source logs the model.");
  assert.equal(loggedColumns([{ judgeYes: 1, judgeNo: 1, disagree: 1, redoRate: 0.1 }]).hiddenLine, "");
});

test("a failing provider says so in words, not by colour alone", () => {
  const page = readFileSync(new URL("../app/settings/reports/page.tsx", import.meta.url), "utf8");
  assert.match(page, /p\.dot && p\.ok === false \? <span className="ml-1 font-semibold text-bad">failing<\/span>/);
  assert.ok(page.includes("border-[#ff6600]") && !/\b(?:text|bg|border)-accent\b/.test(page), "#ff6600 is the only accent");
});

test("on a phone the subtitle wraps, the providers scroll in one row, and each model is a card", () => {
  const page = readFileSync(new URL("../app/settings/reports/page.tsx", import.meta.url), "utf8");
  assert.match(page, /<SettingsPage title="Reports"[^>]* wrapSubtitle>/);
  assert.match(page, /<ul className="mt-3 divide-y divide-line sm:hidden" aria-label="Models">/);
  assert.match(page, /className="-mx-4 mt-2 hidden overflow-x-auto px-4 sm:block"/, "the wide table is off below 640 px");
  // "relative": its screen-reader labels are absolutely placed, and without it they stretched the whole page on a phone
  assert.match(page, /className="relative mt-3 flex gap-x-4 gap-y-1 overflow-x-auto [^"]*sm:flex-wrap sm:overflow-visible" data-provider-strip/);
  const ui = readFileSync(new URL("../app/settings-ui.tsx", import.meta.url), "utf8");
  assert.match(ui, /wrapSubtitle \? "" : "h-5 truncate"/, "the other Settings pages keep their fixed head");
});
