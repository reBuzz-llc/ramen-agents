import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097
import { board, decide, describe, okrProblem, parseProposals, readBoard, weekDates, weekOf } from "../lib/ceo-proposals.ts";

const NOW = new Date(2026, 9, 30, 12, 0, 0).getTime();
const prop = (id: string, bot: string, change: unknown, extra: Record<string, unknown> = {}) => ({
  id,
  ts: "2026-10-30T09:15:00",
  bot,
  change,
  reason: "Lead Gen lists chains the team never sends to",
  metric: "leads listed",
  expected: "fewer leads, more of them sendable",
  status: "open",
  ...extra,
});

async function fixture() {
  const dir = await mkdtemp(path.join(tmpdir(), "ceo-prop-"));
  const files = { proposals: path.join(dir, "ceo-proposals.json"), plan: path.join(dir, "work-plan.json"), applied: path.join(dir, "applied.jsonl") };
  await writeFile(
    files.proposals,
    JSON.stringify({
      version: 1,
      proposals: [
        prop("p-1-lead-gen", "lead-gen", { kind: "goal", text: "List 5 independent Springfield shops a day with a working email" }, { validator_note: "Fits the OKR", validator_note_at: "2026-10-30T09:20:00", future: 1 }),
        prop("p-2-lead-gen", "lead-gen", { kind: "add_rule", text: "Skip chains and franchises" }),
        prop("p-3-lead-gen", "lead-gen", { kind: "drop_rule", rule_id: "r1", text: "Search for businesses, not articles or lists" }),
        prop("p-4-the-ceo", "the-ceo", { kind: "drop_rule", rule_id: "r7", text: "gone" }),
        prop("p-5-lead-gen", "lead-gen", { kind: "teleport" }),
        prop("p-6-old", "lead-gen", { kind: "goal", text: "x" }, { status: "declined", decided_at: "2026-10-20T10:00:00" }),
        prop("p-7-recent", "lead-gen", { kind: "goal", text: "y" }, { status: "approved", decided_at: "2026-10-29T10:00:00" }),
        { id: "", bot: "nobody" },
      ],
    }),
  );
  await writeFile(
    files.plan,
    JSON.stringify({
      version: 1,
      updatedAt: "2026-10-18T15:29:18.554Z",
      bots: {
        "lead-gen": { goal: "follow The CEO instructions.", rules: [{ id: "r1", text: "Search for businesses, not articles or lists" }, { id: "r2", text: "Check each one's own website" }] },
        "package-designer": { goal: "keep me", rules: [] },
      },
    }),
  );
  return files;
}

test("render: open ones oldest first, decided ones only from the last 7 days, malformed skipped", async () => {
  const files = await fixture();
  const b = await readBoard(files, NOW);
  assert.deepEqual(b.open.map((p: { id: string }) => p.id), ["p-1-lead-gen", "p-2-lead-gen", "p-3-lead-gen", "p-4-the-ceo", "p-5-lead-gen"]);
  assert.deepEqual(b.decided.map((p: { id: string }) => p.id), ["p-7-recent"]);
  assert.equal(b.open[0].validator_note, "Fits the OKR");
  assert.equal(describe(b.open[0].change), "New goal: List 5 independent Springfield shops a day with a working email");
  assert.equal(describe(b.open[2].change), "Drop rule r1: Search for businesses, not articles or lists");
  assert.equal(b.open[4].change, null);
  assert.deepEqual(board(parseProposals("not json"), NOW), { open: [], decided: [] });
});

test("approve a goal: work plan changed for that bot only, log line written, status and note saved, fields kept", async () => {
  const files = await fixture();
  const r = await decide("p-1-lead-gen", true, "  yes,   try it  ", files, NOW);
  assert.equal(r.ok, true);
  const plan = JSON.parse(await readFile(files.plan, "utf8"));
  assert.equal(plan.bots["lead-gen"].goal, "List 5 independent Springfield shops a day with a working email");
  assert.equal(plan.bots["lead-gen"].rules.length, 2);
  assert.deepEqual(plan.bots["package-designer"], { goal: "keep me", rules: [] });
  const log = (await readFile(files.applied, "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(log.length, 1);
  assert.equal(log[0].id, "p-1-lead-gen");
  assert.equal(log[0].before.goal, "follow The CEO instructions.");
  assert.equal(log[0].after.goal, "List 5 independent Springfield shops a day with a working email");
  assert.equal(log[0].ts, "2026-10-30T12:00:00");
  const doc = JSON.parse(await readFile(files.proposals, "utf8"));
  const rec = doc.proposals[0];
  assert.equal(rec.status, "approved");
  assert.equal(rec.owner_note, "yes, try it");
  assert.equal(rec.decided_at, "2026-10-30T12:00:00");
  assert.equal(rec.future, 1);
  assert.equal(rec.validator_note_at, "2026-10-30T09:20:00");
  assert.deepEqual(await decide("p-1-lead-gen", true, "", files, NOW), { ok: false, error: "already approved" });
  await assert.rejects(stat(files.proposals + ".lock"));
});

test("approve rules: add gets the next id, drop removes it; a gone rule or unknown kind fails and stays open", async () => {
  const files = await fixture();
  assert.equal((await decide("p-2-lead-gen", true, "", files, NOW)).ok, true);
  assert.equal((await decide("p-3-lead-gen", true, "", files, NOW)).ok, true);
  const plan = JSON.parse(await readFile(files.plan, "utf8"));
  assert.deepEqual(plan.bots["lead-gen"].rules, [{ id: "r2", text: "Check each one's own website" }, { id: "r3", text: "Skip chains and franchises" }]);
  const bad = await decide("p-4-the-ceo", true, "", files, NOW);
  assert.equal(bad.ok, false);
  assert.match((bad as { error: string }).error, /r7 is no longer/);
  assert.equal((await decide("p-5-lead-gen", true, "", files, NOW)).ok, false);
  const doc = JSON.parse(await readFile(files.proposals, "utf8"));
  assert.equal(doc.proposals[3].status, "open");
  assert.equal(doc.proposals[4].status, "open");
  assert.equal((await readFile(files.applied, "utf8")).trim().split("\n").length, 2);
});

test("decline: status and note saved, work plan and log untouched", async () => {
  const files = await fixture();
  const planBefore = await readFile(files.plan, "utf8");
  const r = await decide("p-2-lead-gen", false, "chains are fine for now", files, NOW);
  assert.equal(r.ok, true);
  assert.equal(await readFile(files.plan, "utf8"), planBefore);
  await assert.rejects(stat(files.applied));
  const rec = JSON.parse(await readFile(files.proposals, "utf8")).proposals[1];
  assert.equal(rec.status, "declined");
  assert.equal(rec.owner_note, "chains are fine for now");
});

async function editFixture(changes: Record<string, unknown>[]) {
  const files = await fixture();
  await writeFile(files.proposals, JSON.stringify({ version: 1, proposals: changes.map((c, i) => prop(`e-${i}`, "lead-gen", c)) }));
  const plan = JSON.parse(await readFile(files.plan, "utf8"));
  plan.bots["lead-gen"].rules = [
    { id: "r1", text: "Search for businesses, not articles or lists", by: "owner" },
    { id: "c1", text: "Skip chains", by: "ceo" },
  ];
  await writeFile(files.plan, JSON.stringify(plan));
  return files;
}

test("edit_rule: read with its old wording, approve rewords it in place keeping id and by", async () => {
  const files = await editFixture([
    { kind: "edit_rule", rule_id: "c1", text: "Skip chains and franchises", before: "Skip chains" },
    { kind: "edit_rule", rule_id: "r1", text: "Search for businesses only", before: "Search for businesses, not articles or lists" },
  ]);
  const b = await readBoard(files, NOW);
  assert.deepEqual(b.open[0].change, { kind: "edit_rule", rule_id: "c1", text: "Skip chains and franchises", before: "Skip chains" });
  assert.equal(describe(b.open[0].change), "Reword rule c1: Skip chains and franchises");
  assert.equal((await decide("e-0", true, "", files, NOW)).ok, true);
  assert.equal((await decide("e-1", true, "", files, NOW)).ok, true);
  const plan = JSON.parse(await readFile(files.plan, "utf8"));
  assert.deepEqual(plan.bots["lead-gen"].rules, [
    { id: "r1", text: "Search for businesses only", by: "owner" },
    { id: "c1", text: "Skip chains and franchises", by: "ceo" },
  ]);
  const log = (await readFile(files.applied, "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(log[0].before.rules[1].text, "Skip chains");
});

test("edit_rule: changed since or a missing rule changes nothing and stays open; a decline changes nothing", async () => {
  const files = await editFixture([
    { kind: "edit_rule", rule_id: "c1", text: "Skip chains and franchises", before: "Skip big chains" },
    { kind: "edit_rule", rule_id: "c9", text: "Anything", before: "Gone" },
    { kind: "edit_rule", rule_id: "r1", text: "Search for businesses only", before: "Search for businesses, not articles or lists" },
    { kind: "edit_rule", rule_id: "c1", text: "" },
  ]);
  const planBefore = await readFile(files.plan, "utf8");
  assert.deepEqual(await decide("e-0", true, "", files, NOW), { ok: false, error: "changed since: approve it by hand" });
  const gone = await decide("e-1", true, "", files, NOW);
  assert.equal(gone.ok, false);
  assert.match((gone as { error: string }).error, /c9 is no longer/);
  assert.equal((await decide("e-2", false, "keep it", files, NOW)).ok, true);
  assert.equal(await readFile(files.plan, "utf8"), planBefore);
  await assert.rejects(stat(files.applied));
  const doc = JSON.parse(await readFile(files.proposals, "utf8"));
  assert.deepEqual(doc.proposals.map((p: { status: string }) => p.status), ["open", "open", "declined", "open"]);
  assert.equal((await readBoard(files, NOW)).open.find((p: { id: string }) => p.id === "e-3")?.change, null);
});

async function okrFixture(krs: string[]) {
  const files = await fixture();
  const change = { kind: "okr", objective: "Book three client calls from the sample sites", key_results: krs, week: { from: "2026-11-23", to: "2026-11-29" } };
  await writeFile(files.proposals, JSON.stringify({ version: 1, proposals: [prop("okr-1", "the-ceo", change, { future: 2 })] }));
  return files;
}
const KRS = ["Publish 12 sample sites", "Send 40 first messages with a sample link", "Book 3 calls"];

test("okr: read with its objective, three key results and the week's Monday; the dates in words", async () => {
  const files = await okrFixture(KRS);
  const p = (await readBoard(files, NOW)).open[0];
  assert.deepEqual(p.change, { kind: "okr", objective: "Book three client calls from the sample sites", key_results: KRS, week: "2026-11-23" });
  assert.equal(describe(p.change), "This week's objective: Book three client calls from the sample sites");
  assert.equal(weekDates("2026-11-23"), "Mon 11-23 – Sun 11-29");
  assert.equal(weekOf("2026-W48"), "2026-11-23");
  assert.equal(weekOf("2026-11-25"), "2026-11-23"); // any day reads as its week's Monday
  assert.equal(weekOf({ to: "x" }), "");
  assert.equal(okrProblem(p.change), "");
});

test("okr: approve marks it approved by the owner and writes nothing to the work plan; decline changes nothing", async () => {
  const files = await okrFixture(KRS);
  const planBefore = await readFile(files.plan, "utf8");
  const r = await decide("okr-1", true, "go", files, NOW);
  assert.equal(r.ok, true);
  assert.equal(await readFile(files.plan, "utf8"), planBefore);
  await assert.rejects(stat(files.applied));
  const rec = JSON.parse(await readFile(files.proposals, "utf8")).proposals[0];
  assert.equal(rec.status, "approved");
  assert.equal(rec.decided_by, "owner");
  assert.equal(rec.future, 2);
  // the Validator writes okr-week.md and sets "applied": still the owner's approval in the box, not a CEO change to undo
  rec.status = "applied";
  rec.applied_at = "2026-10-30T12:05:00";
  await writeFile(files.proposals, JSON.stringify({ version: 1, proposals: [rec] }));
  assert.equal((await readBoard(files, NOW)).decided[0]?.status, "approved");
  const declined = await okrFixture(KRS);
  assert.equal((await decide("okr-1", false, "", declined, NOW)).ok, true);
  assert.equal(JSON.parse(await readFile(declined.proposals, "utf8")).proposals[0].status, "declined");
});

test("okr: fewer than three key results are shown, and Approve says why it cannot", async () => {
  const files = await okrFixture(KRS.slice(0, 2));
  const p = (await readBoard(files, NOW)).open[0];
  assert.equal((p.change as { key_results: string[] }).key_results.length, 2);
  assert.equal(okrProblem(p.change), "it needs three key results; it has 2");
  assert.deepEqual(await decide("okr-1", true, "", files, NOW), { ok: false, error: "it needs three key results; it has 2" });
  assert.equal(JSON.parse(await readFile(files.proposals, "utf8")).proposals[0].status, "open");
});
