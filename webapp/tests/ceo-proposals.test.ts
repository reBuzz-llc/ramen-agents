import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rmdir, writeFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";
// @ts-expect-error TS5097
import { board, changeProblem, decide, describe, historyWords, okrProblem, parseProposals, readBoard, weekDates, weekOf } from "../lib/ceo-proposals.ts";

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
  const files = { proposals: path.join(dir, "ceo-proposals.json"), plan: path.join(dir, "work-plan.json"), applied: path.join(dir, "applied.jsonl"), goals: path.join(dir, "daily-goals.json"), bots: path.join(dir, "bots") };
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

// The proposal's body as the page renders it: bundled with esbuild, rendered with react-dom/server.
async function bodyHtml(p: unknown): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "ceo-prop-body-"));
  const out = await build({
    stdin: {
      contents: [
        'import { createElement } from "react";',
        'import { renderToStaticMarkup } from "react-dom/server";',
        'import { Body } from "./app/ceo-proposals.tsx";',
        'export const render = (p) => renderToStaticMarkup(createElement(Body, { p, bot: "The CEO" }));',
      ].join("\n"),
      resolveDir: path.resolve(import.meta.dirname, ".."),
      loader: "tsx",
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    jsx: "automatic",
    logLevel: "silent",
    write: false,
  });
  await writeFile(path.join(dir, "body.cjs"), out.outputFiles[0].text);
  return createRequire(import.meta.url)(path.join(dir, "body.cjs")).render(p);
}

/** The block elements inside an open <p>: the browser closes the <p> there, so the page no longer matches what was sent. */
function blocksInParagraphs(html: string): string[] {
  const BLOCK = /^(address|article|aside|blockquote|details|div|dl|fieldset|figure|footer|form|h[1-6]|header|hr|main|menu|nav|ol|p|pre|section|table|ul)$/;
  const open: string[] = [], found: string[] = [];
  for (const [, close, tag, rest] of html.matchAll(/<(\/?)([a-z][a-z0-9]*)([^>]*)>/g)) {
    if (close) open.splice(open.lastIndexOf(tag));
    else {
      if (BLOCK.test(tag) && open.includes("p")) found.push(tag);
      if (!/^(br|hr|img|input)$/.test(tag) && !rest.endsWith("/")) open.push(tag);
    }
  }
  return found;
}

test("a proposal's body holds no block element inside a paragraph, key results included", async () => {
  assert.deepEqual(blocksInParagraphs("<p>a<span><ol><li>b</li></ol></span></p><div><p>c</p></div>"), ["ol"], "the check sees the fault");
  const [p] = parseProposals(JSON.stringify({ proposals: [prop("p-okr", "the-ceo", { kind: "okr", objective: "Ten replies", key_results: ["Send 20", "Answer in a day", "Two meetings"], week: "2026-11-02" }, { validator_note: "Fits" })] }));
  const html = await bodyHtml(p);
  assert.equal(html.match(/<li>/g)?.length, 3, "the three key results are there");
  assert.deepEqual(blocksInParagraphs(html), []);
});

const OLD_GOAL = "Close pipeline gaps.\n\nCheck before asking.";
const NEW_GOAL = `Fill every lead's contact.\n\n${"Read first, then ask. ".repeat(40).trim()}`; // longer than the plan's limit: never cut
const GOALS = { _note: "the owner edits", "lead-gen": 10, "the-ceo": 3, "outreach-writer-new-drafts": 0 };
async function goalFixture(list: [string, unknown, Record<string, unknown>?][], live = OLD_GOAL) {
  const files = await fixture();
  await writeFile(files.proposals, JSON.stringify({ version: 1, proposals: list.map(([bot, c, extra], i) => prop(`g-${i}`, bot, c, extra)) }));
  await writeFile(files.goals, JSON.stringify(GOALS, null, 2) + "\n");
  await mkdir(path.join(files.bots, "the-ceo", "workspace"), { recursive: true });
  const own = path.join(files.bots, "the-ceo", "workspace", "self_goal.md");
  if (live) await writeFile(own, live + "\n");
  return { files, own };
}
const statuses = async (files: { proposals: string }) => JSON.parse(await readFile(files.proposals, "utf8")).proposals.map((p: { status: string }) => p.status);
const errorOf = (r: unknown) => (r as { error?: string }).error ?? "";

test("own_goal: approve writes self_goal.md whole, logs it, marks it approved; the work plan stays", async () => {
  const { files, own } = await goalFixture([["the-ceo", { kind: "own_goal", text: NEW_GOAL, before: OLD_GOAL }]]);
  const plan = await readFile(files.plan, "utf8");
  assert.equal((await decide("g-0", true, "yes", files, NOW)).ok, true);
  assert.equal(await readFile(own, "utf8"), NEW_GOAL + "\n");
  assert.equal(await readFile(files.plan, "utf8"), plan);
  assert.deepEqual(JSON.parse(await readFile(files.applied, "utf8")), { id: "g-0", bot: "the-ceo", field: "self_goal.md", before: OLD_GOAL, after: NEW_GOAL, ts: "2026-10-30T12:00:00" });
  const rec = JSON.parse(await readFile(files.proposals, "utf8")).proposals[0];
  assert.deepEqual([rec.status, rec.decided_at, rec.decided_by, rec.owner_note], ["approved", "2026-10-30T12:00:00", "owner", "yes"]);
});

test("own_goal: a first goal is written; a goal changed since, a path for a name or no workspace writes nothing", async () => {
  const first = await goalFixture([["the-ceo", { kind: "own_goal", text: "New", before: "" }]], "");
  assert.equal((await decide("g-0", true, "", first.files, NOW)).ok, true);
  assert.equal(await readFile(first.own, "utf8"), "New\n");
  const { files, own } = await goalFixture([
    ["the-ceo", { kind: "own_goal", text: "New", before: "Another goal" }],
    ["../the-ceo", { kind: "own_goal", text: "New", before: OLD_GOAL }],
    ["scout", { kind: "own_goal", text: "New", before: "" }],
  ]);
  assert.match(errorOf(await decide("g-0", true, "", files, NOW)), /changed since it was proposed \(now: Close pipeline gaps\./);
  assert.match(errorOf(await decide("g-1", true, "", files, NOW)), /not a member/);
  assert.match(errorOf(await decide("g-2", true, "", files, NOW)), /no workspace/);
  assert.equal(await readFile(own, "utf8"), OLD_GOAL + "\n");
  assert.deepEqual(await statuses(files), ["open", "open", "open"]);
  await assert.rejects(stat(files.applied));
});

test("daily_goal: approve sets that bot's number only, in the file's own shape, under its lock", async () => {
  const { files } = await goalFixture([["lead-gen", { kind: "daily_goal", number: 15, before: 10 }]]);
  assert.equal((await decide("g-0", true, "", files, NOW)).ok, true);
  assert.equal(await readFile(files.goals, "utf8"), JSON.stringify({ ...GOALS, "lead-gen": 15 }, null, 2) + "\n");
  assert.deepEqual(JSON.parse(await readFile(files.applied, "utf8")), { id: "g-0", bot: "lead-gen", field: "daily-goals.json lead-gen", before: 10, after: 15, ts: "2026-10-30T12:00:00" });
  assert.deepEqual(await statuses(files), ["approved"]);
  await assert.rejects(stat(files.goals + ".lock"));
});

test("daily_goal: 0, a part number, the owner's key, a member with no number and a stale before are refused", async () => {
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ["lead-gen", { number: 0, before: 10 }, /of 0 stops the member/],
    ["lead-gen", { number: 2.5, before: 10 }, /whole number/],
    ["lead-gen", { number: -1, before: 10 }, /whole number/],
    ["outreach-writer-new-drafts", { number: 5, before: 0 }, /owner's number/],
    ["scout", { number: 5, before: null }, /no daily number/],
    ["_note", { number: 5, before: null }, /not a member/],
    ["lead-gen", { number: 15, before: 8 }, /changed since it was proposed \(now: 10\)/],
  ];
  const { files } = await goalFixture(cases.map(([bot, c]) => [bot, { kind: "daily_goal", ...c }]));
  const was = await readFile(files.goals, "utf8");
  for (const [i, [, , why]] of cases.entries()) assert.match(errorOf(await decide(`g-${i}`, true, "", files, NOW)), why);
  assert.equal(await readFile(files.goals, "utf8"), was);
  assert.ok((await statuses(files)).every((s: string) => s === "open"));
  assert.match(changeProblem({ kind: "daily_goal", number: 0, before: 10 }), /of 0/);
  assert.equal(changeProblem({ kind: "daily_goal", number: 1, before: 10 }), "");
});

test("goal with before: applied over the goal the owner saw, not over a later one; a retried click still lands", async () => {
  const live = "follow The CEO instructions.";
  const { files } = await goalFixture([
    ["lead-gen", { kind: "goal", text: "Stale", before: "An older goal" }],
    ["lead-gen", { kind: "goal", text: "List 5 shops a day", before: live }],
    ["lead-gen", { kind: "goal", text: "List 5 shops a day", before: live }],
  ]);
  assert.match(errorOf(await decide("g-0", true, "", files, NOW)), /changed since/);
  assert.equal((await decide("g-1", true, "", files, NOW)).ok, true);
  assert.equal((await decide("g-2", true, "", files, NOW)).ok, true); // already in place
  assert.equal(JSON.parse(await readFile(files.plan, "utf8")).bots["lead-gen"].goal, "List 5 shops a day");
  assert.deepEqual(await statuses(files), ["open", "approved", "approved"]);
});

test("a decline writes neither goal file", async () => {
  const { files, own } = await goalFixture([
    ["the-ceo", { kind: "own_goal", text: "New", before: OLD_GOAL }],
    ["lead-gen", { kind: "daily_goal", number: 15, before: 10 }],
    ["lead-gen", { kind: "daily_goal", number: 0, before: 10 }],
  ]);
  const was = await readFile(files.goals, "utf8");
  for (const id of ["g-0", "g-1", "g-2"]) assert.equal((await decide(id, false, "", files, NOW)).ok, true);
  assert.equal(await readFile(own, "utf8"), OLD_GOAL + "\n");
  assert.equal(await readFile(files.goals, "utf8"), was);
  await assert.rejects(stat(files.applied));
  assert.deepEqual(await statuses(files), ["declined", "declined", "declined"]);
});

test("the card shows before and after side by side and how often the goal changed", async () => {
  const h = { goal_history: { last_changed: "2026-10-28T14:05:00", changes_7d: 3 } };
  const { files } = await goalFixture([
    ["the-ceo", { kind: "own_goal", text: "New own", before: OLD_GOAL }, h],
    ["lead-gen", { kind: "daily_goal", number: 15, before: 10 }, { goal_history: { last_changed: "", changes_7d: 0 } }],
    ["lead-gen", { kind: "goal", text: "List 5", before: "" }, h],
    ["lead-gen", { kind: "goal", text: "Older record" }],
  ]);
  const open = (await readBoard(files, NOW)).open;
  assert.equal(describe(open[0].change), "New goal for itself: New own");
  assert.equal(describe(open[1].change), "Daily number: 10 → 15");
  assert.equal(historyWords(open[1].goal_history), "No goal change on record · 0 changes in 7 days");
  assert.equal(historyWords({ last_changed: "2026-10-28T14:05:00", changes_7d: 1 }), "Goal last changed 10-28 14:05 · 1 change in 7 days");
  assert.equal(open[3].goal_history, null);
  const html = await Promise.all(open.map(bodyHtml));
  assert.match(html[0], /data-before-after="own_goal"[\s\S]*Before<\/span>Close pipeline gaps\.[\s\S]*After<\/span>New own/);
  assert.match(html[0], /Goal last changed 10-28 14:05 · 3 changes in 7 days/);
  assert.match(html[1], /data-before-after="daily_goal"[\s\S]*Before<\/span>10<[\s\S]*After<\/span>15</);
  assert.match(html[2], /Before<\/span>\(none\)<[\s\S]*After<\/span>List 5</);
  assert.doesNotMatch(html[3], /data-before-after|in 7 days/);
  for (const x of html) assert.deepEqual(blocksInParagraphs(x), []);
});

test("approving a goal waits for work-plan.json's lock and keeps what the holder wrote", async () => {
  const { files } = await goalFixture([["lead-gen", { kind: "goal", text: "List 5 shops a day", before: "follow The CEO instructions." }]]);
  const lock = files.plan + ".lock";
  await mkdir(lock); // the engine is writing
  let settled = false;
  const click = decide("g-0", true, "", files, NOW).finally(() => (settled = true));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(settled, false, "it waits while the lock is held");
  const plan = JSON.parse(await readFile(files.plan, "utf8"));
  plan.bots["package-designer"].goal = "written by the engine meanwhile";
  await writeFile(files.plan, JSON.stringify(plan));
  await rmdir(lock);
  assert.equal((await click).ok, true);
  const after = JSON.parse(await readFile(files.plan, "utf8"));
  assert.equal(after.bots["lead-gen"].goal, "List 5 shops a day");
  assert.equal(after.bots["package-designer"].goal, "written by the engine meanwhile");
  await assert.rejects(stat(lock), "the lock is given back");
});

test("an approval that cannot be applied gives the plan's lock back too", async () => {
  const { files } = await goalFixture([["lead-gen", { kind: "goal", text: "Stale", before: "An older goal" }]]);
  assert.equal((await decide("g-0", true, "", files, NOW)).ok, false);
  await assert.rejects(stat(files.plan + ".lock"));
});
