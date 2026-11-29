import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097
import { MAX_GOAL, MAX_RULE, oneLine, overBy, planProblem } from "../lib/plan-limits.ts";
// @ts-expect-error TS5097
import { changeOver, decide, parseProposals } from "../lib/ceo-proposals.ts";

const NOW = new Date(2026, 10, 20, 12, 0, 0).getTime();
const words = (n: number) => "a".repeat(n);

test("the save's check: the count in the message, never a cut text; at the limit is fine", () => {
  assert.equal(overBy(words(160), MAX_RULE), "");
  assert.equal(overBy(words(187), MAX_RULE), "187 characters; at most 160");
  assert.equal(overBy(`  ${words(100)}\n\n${words(99)}  `, MAX_GOAL), "", "spaces collapse first: 100 + 1 + 99 = 200");
  assert.equal(planProblem(words(201), []), "The goal is 201 characters; at most 200.");
  assert.equal(planProblem("ok", [{ id: "r1", text: "fine" }, { id: "r2", text: words(170) }]), "Rule 2 (r2) is 170 characters; at most 160.");
  assert.equal(planProblem("ok", Array.from({ length: 9 }, (_, i) => ({ id: `r${i + 1}`, text: "x" }))), "9 rules; at most 8.");
  assert.equal(planProblem("ok", [{ text: "  " }, { id: "r1", text: words(160) }]), "", "an empty rule is not counted");
  assert.equal(oneLine(`${words(300)} `).length, 300, "never shortened");
});

async function fixture(change: unknown, planText = "") {
  const dir = await mkdtemp(path.join(tmpdir(), "plan-643-"));
  const files = { proposals: path.join(dir, "ceo-proposals.json"), plan: path.join(dir, "work-plan.json"), applied: path.join(dir, "applied.jsonl") };
  await writeFile(files.proposals, JSON.stringify({ version: 1, proposals: [{ id: "p-1", ts: "2026-11-20T09:00:00", bot: "lead-gen", change, reason: "r", metric: "m", expected: "e", status: "open" }] }));
  const plan = planText || JSON.stringify({ version: 1, updatedAt: null, bots: { "lead-gen": { goal: words(230), rules: [{ id: "r1", text: words(175) }] }, "example-member": { goal: "keep", rules: [{ id: "r1", text: words(161) }] } } });
  await writeFile(files.plan, plan);
  return { files, plan };
}

test("a CEO proposal over the limit: refused with the count, for The CEO to see; the work plan is not touched", async () => {
  const { files, plan } = await fixture({ kind: "add_rule", text: words(161) });
  assert.equal(changeOver({ kind: "add_rule", text: words(161) }), "the rule is 161 characters; at most 160");
  const r = await decide("p-1", true, "", files, NOW);
  assert.deepEqual(r, { ok: false, error: "Not applied: the rule is 161 characters; at most 160. The CEO sees it as refused." });
  assert.equal(await readFile(files.plan, "utf8"), plan, "nothing written, nothing cut");
  const raw = JSON.parse(await readFile(files.proposals, "utf8")).proposals[0];
  assert.equal(raw.status, "refused");
  assert.equal(raw.refused_reason, "too long: the rule is 161 characters; at most 160");
  const [p] = parseProposals(await readFile(files.proposals, "utf8"));
  assert.equal(p.status, "refused", "listed as decided, not open again");
  assert.equal(p.refused_reason, "too long: the rule is 161 characters; at most 160");
  assert.deepEqual(await decide("p-1", true, "", files, NOW), { ok: false, error: "already refused" });
});

test("a goal over 200 characters is refused too; one within the limit is applied whole, and the file's other over-long texts stay as they are", async () => {
  const long = await fixture({ kind: "goal", text: words(201) });
  assert.equal((await decide("p-1", true, "", long.files, NOW)).ok, false);
  const fits = await fixture({ kind: "goal", text: `${words(150)} keep every word` });
  assert.equal((await decide("p-1", true, "", fits.files, NOW)).ok, true);
  const plan = JSON.parse(await readFile(fits.files.plan, "utf8"));
  assert.equal(plan.bots["lead-gen"].goal, `${words(150)} keep every word`);
  assert.equal(plan.bots["lead-gen"].rules[0].text, words(175), "an existing over-long rule is read and written back whole");
  assert.equal(plan.bots["example-member"].rules[0].text, words(161), "another member's text untouched");
});
