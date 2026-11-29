import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { decide, parseItems, partition } from "../lib/owner-decisions.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { againOf, answerWord, changedLine, dayWord, sameAsBefore } from "../lib/decision-again.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { REJECT } from "../lib/decision-outcomes.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { LINES, OLD_NAMES, TEAM } from "../lib/ext-team.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { noticeAgain } from "../lib/ext-notice-kinds.ts";
const HAS_NOTICES = noticeAgain({ kind: "site-focus", status: "decided" }, "x") !== null;

const NOW = new Date(2026, 10, 24, 12, 0, 0).getTime();
const AT = "2026-11-23T09:30:00";
const items = () => [
  { id: "q-proposal", from: TEAM.keeper, since: "2026-11-23", text: "Run the import?", options: ["Run it", "Wait"], recommended: "Run it", why: "the list is ready", outcome: "The team runs it tonight.", status: "decided", choice: "Run it", note: "", decided_at: AT },
  { id: "q-open", since: "2026-11-23", text: "Which colour?", options: ["Orange", "Blue"], status: "decided", choice: "", note: "orange, please", decided_at: AT },
  { id: "q-creator", from: OLD_NAMES[0] ?? "",  ts: "2026-11-22", title: "Keep the card?", options: ["Keep", "Drop", "Ask"], status: "answered", answer: "Keep", answered_at: AT },
  { id: "bill-clear", from: "engine", since: "2026-11-22", text: "Mistral may need billing.", options: ["Still free: use it again", "Keep it off"], status: "decided", choice: "Still free: use it again", decided_at: AT },
  { id: "bill-off", from: "engine", since: "2026-11-22", text: "Gemini may need billing.", options: ["Still free: use it again", "Keep it off"], status: "decided", choice: "Keep it off", decided_at: AT },
  { id: "tpl", kind: "template", title: "New template from Jordan: x", template: { channel: "email", group: "cafes", template: "Hi", status: "approved" }, status: "decided", choice: "Approve", decided_at: AT },
  { id: "tpl-dec-open", kind: "template", title: "New template from Jordan: y", template: { channel: "whatsapp", group: "cafes", template: "Hi", status: "open", failed_rules: [{ rule: "OW04", detail: "contact details" }] }, status: "decided", choice: "Decline", decided_at: AT },
  { id: "tpl-app-open", kind: "template", title: "New template from Casey: z", template: { channel: "email", group: "shops", template: "Hi", status: "open" }, status: "decided", choice: "Approve", decided_at: AT },
  { id: "tpl-replaced", kind: "template", title: "New template from Jordan: w", template: { channel: "email", group: "cafes", template: "Hi", status: "replaced" }, status: "decided", choice: "Approve", decided_at: AT },
  { id: "focus-sent", kind: "site-focus", title: "A member: nothing to improve", sample: { id: "0b3c1a2e-1111-2222-3333-444455556666", business: "A" }, status: "decided", choice: "", note: "the menu", decided_at: AT },
  { id: "focus-closed", kind: "site-focus", title: "A member: nothing to improve", status: "done", decided_at: AT },
  { id: "help", kind: "site-help", title: "A member needs help on A", status: "done", decided_at: AT },
  { id: "todo", since: "2026-11-23", text: "Set the Mac to never sleep", options: [], status: "done", decided_at: AT },
  { id: "still-open", since: "2026-11-23", text: "Open one", options: ["Yes", "No"], recommended: "Yes", status: "open" },
];

async function fixture() {
  const dir = await mkdtemp(path.join(tmpdir(), "again-"));
  const files = { items: path.join(dir, "owner-decisions.json"), log: path.join(dir, "owner-decisions-log.jsonl") };
  await writeFile(files.items, JSON.stringify({ version: 1, items: items() }));
  await writeFile(files.log, "");
  return files;
}
type Shown = { kind: string; chose: string; line: string; why: string; answers: { value: string; label: string; line: string }[] };
/** againOf's answer read as one shape: the test checks `kind` first, so the fields it then reads are there. */
const ag = (id: string) => againOf(byId(id)) as unknown as Shown;
const byId = (id: string) => parseItems(JSON.stringify({ items: items() })).find((d: { id: string }) => d.id === id)!;

test("per kind, Think again is on, off with its reason, or not shown", () => {
  const p = ag("q-proposal");
  assert.equal(p.kind, "on");
  assert.equal(p.chose, "You chose Run it on Nov 23.");
  assert.equal(p.line.includes(LINES.againSaved), true);
  assert.deepEqual(p.answers.map((o: { label: string; line: string }) => [o.label, o.line]), [["Approve Run it", "The team runs it tonight."], ["Reject", `Nothing changes. Your note goes back to ${TEAM.keeper}.`]], "the card as it was asked");
  const o = ag("q-open");
  assert.deepEqual([o.kind, o.chose, o.answers], ["on", "You chose “orange, please” on Nov 23.", null], "a question with no proposal is answered in words again");
  assert.equal(ag("q-creator").chose, "You chose Keep on Nov 23.", "an older name's shape reads the same");
  assert.deepEqual(againOf(byId("bill-clear")), { kind: "off", why: "Already done on Nov 23: this provider is in use again. A new bench asks again." });
  const b = ag("bill-off");
  assert.equal(b.kind, "on");
  assert.equal(b.answers.find((x: { value: string }) => x.value === "Still free: use it again")?.line, "Approve now puts this provider back in use.");
  assert.deepEqual(againOf(byId("tpl")), { kind: "off", why: "Sent to Peek on Nov 23: a change needs a new proposal." });
  if (HAS_NOTICES) assert.deepEqual(againOf(byId("focus-sent")), { kind: "off", why: "Sent to Peek on Nov 23: add a new note on Peek." });
  for (const id of [...(HAS_NOTICES ? ["focus-closed", "help"] : []), "todo", "still-open"]) assert.deepEqual(againOf(byId(id)), { kind: "none" }, id);
});

test("a re-decided item keeps both answers, in the item and on the log line, and stays under Show decided", async () => {
  const files = await fixture();
  const r = await decide("q-proposal", { kind: "reject" }, "not this week", { files, now: NOW, again: true });
  assert.ok(r.ok);
  assert.deepEqual([r.item.status, r.item.choice, r.item.note], ["decided", "Rejected", "not this week"]);
  assert.deepEqual(r.item.earlier, [{ status: "decided", choice: "Run it", note: "", decided_at: AT, replaced_at: "2026-11-24T12:00:00" }]);
  const log = (await readFile(files.log, "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(log.length, 1);
  assert.deepEqual(log[0].replaces, { status: "decided", choice: "Run it", note: "", decided_at: AT });
  assert.equal(log[0].choice, "Rejected");
  // a third answer: every earlier one is still there, oldest first
  const r2 = await decide("q-proposal", { kind: "choose", choice: "Run it" }, "", { files, now: NOW + 60_000, again: true });
  assert.ok(r2.ok);
  assert.deepEqual(r2.item.earlier.map((e: { choice: string }) => e.choice), ["Run it", "Rejected"]);
  const { decided } = partition(parseItems(await readFile(files.items, "utf8")), NOW + 120_000);
  const row = decided.find((d: { id: string }) => d.id === "q-proposal")!;
  assert.equal(changedLine(row.earlier), "changed on Nov 24, was Reject");
});

test("a question answered in words, and an older name's shape, are re-decided without the old answer showing as current", async () => {
  const files = await fixture();
  const r = await decide("q-creator", { kind: "note" }, "drop it after all", { files, now: NOW, again: true });
  assert.ok(r.ok);
  assert.deepEqual([r.item.status, r.item.choice, r.item.note], ["decided", "", "drop it after all"]);
  const raw = JSON.parse(await readFile(files.items, "utf8")).items.find((x: { id: string }) => x.id === "q-creator");
  assert.deepEqual([raw.answer, raw.answered_at, raw.earlier[0].choice], ["", "2026-11-24T12:00:00", "Keep"]);
  const o = await decide("q-open", { kind: "note" }, "blue", { files, now: NOW, again: true });
  assert.ok(o.ok);
  assert.equal(answerWord(o.item.earlier[0]), "“orange, please”");
});

test("after Keep it off, Still free puts the provider back; after Still free, nothing can be changed here", async () => {
  const files = await fixture();
  const r = await decide("bill-off", { kind: "choose", choice: "Still free: use it again" }, "", { files, now: NOW, again: true });
  assert.ok(r.ok);
  assert.equal(r.item.choice, "Still free: use it again", "the exact answer billing_watch.py reads");
  const before = await readFile(files.items, "utf8");
  const off = await decide("bill-clear", { kind: "choose", choice: "Keep it off" }, "", { files, now: NOW, again: true });
  assert.deepEqual(off, { ok: false, error: "Already done on Nov 23: this provider is in use again. A new bench asks again." });
  assert.equal(await readFile(files.items, "utf8"), before);
});

test("the refused cases write nothing and log nothing", async () => {
  const files = await fixture();
  const before = await readFile(files.items, "utf8");
  const cases: [string, Parameters<typeof decide>[1], string, boolean, RegExp][] = [
    ["tpl", { kind: "choose", choice: "Decline" }, "", true, /Sent to Peek on Nov 23/],
    ["tpl-app-open", { kind: "choose", choice: "Decline" }, "", true, /An Approve is not changed here/],
    ["tpl-replaced", { kind: "choose", choice: "Decline" }, "", true, /cannot be answered again/],
    ["tpl-dec-open", { kind: "choose", choice: "Decline" }, "", true, /already gave/],
    ...(HAS_NOTICES
      ? ([
          ["focus-sent", { kind: "note" }, "x", true, /add a new note on Peek/],
          ["focus-closed", { kind: "note" }, "x", true, /cannot be answered again/],
          ["help", { kind: "done" }, "", true, /cannot be answered again/],
        ] as [string, Parameters<typeof decide>[1], string, boolean, RegExp][])
      : []),
    ["todo", { kind: "done" }, "", true, /cannot be answered again/],
    ["q-proposal", { kind: "reject" }, "", false, /already answered/],
    ["q-proposal", { kind: "choose", choice: "Run it" }, "", true, /already gave/],
    ["q-proposal", { kind: "later" }, "", true, /one of its answers/],
    ["q-proposal", { kind: "done" }, "", true, /one of its answers/],
    ["still-open", { kind: "choose", choice: "Yes" }, "", true, /not answered yet/],
  ];
  for (const [id, answer, note, again, err] of cases) {
    const r = await decide(id, answer, note, { files, now: NOW, again });
    assert.equal(r.ok, false, id);
    assert.match(r.error, err, id);
  }
  assert.equal(await readFile(files.items, "utf8"), before);
  assert.equal(await readFile(files.log, "utf8"), "");
});

test("the column that repeats the earlier answer is off; dates in words", () => {
  const off = sameAsBefore("Rejected");
  assert.equal(off({ value: REJECT, label: "Reject", line: "" }), true);
  assert.equal(sameAsBefore("Run it")({ value: "Run it", label: "", line: "" }), true);
  assert.equal(sameAsBefore("Run it")({ value: REJECT, label: "", line: "" }), false);
  assert.equal(dayWord("2026-11-04T08:00:00"), "Nov 4");
  assert.equal(dayWord("soon"), "soon");
  assert.equal(changedLine([]), "");
});

test("page: the Think again click writes nothing; only the re-opened card's answer is sent, with again", () => {
  const btn = readFileSync(new URL("../app/think-again.tsx", import.meta.url), "utf8");
  assert.ok(!/fetch\(|router\.refresh/.test(btn), "the click only opens the card");
  assert.match(btn, /Keep my answer/);
  assert.match(btn, /disabled>\s*Think again/);
  const box = readFileSync(new URL("../app/owner-decisions.tsx", import.meta.url), "utf8");
  const shown = box.slice(box.indexOf("Show decided ("));
  assert.match(shown, /againOf\(d\)/);
  assert.match(shown, /<ThinkAgain off=\{again\.why\} \/>/);
  assert.match(shown, /answerBlock\(d, \{ answers: again\.answers \}\)/);
  assert.match(shown, /changedLine\(d\.earlier\)/);
  const actions = readFileSync(new URL("../app/decision-actions.tsx", import.meta.url), "utf8");
  assert.match(actions, /\.\.\.\(again \? \{ again: true \} : \{\}\)/);
  const route = readFileSync(new URL("../app/api/owner-decisions/route.ts", import.meta.url), "utf8");
  assert.match(route, /\{ again: body\.again === true \}/);
  assert.match(route, /body\.again === true && answer\.kind === "reply"/, "a site-focus note is never re-sent to Peek");
});

test("a template's answer is changeable only while Peek still has it open, and only a Decline; never called sent before it is", () => {
  const on = ag("tpl-dec-open");
  assert.deepEqual([on.kind, on.chose, on.line], ["on", "You chose Decline on Nov 23.", "Goes to Peek at the next sweep; you can still change it."]);
  assert.equal((againOf(byId("tpl-dec-open")) as { note?: string }).note, "Goes to Peek at the next sweep; you can still change it.", "said beside the button too");
  assert.deepEqual(on.answers.map((o) => [o.value, o.line]), [
    ["Approve", "It becomes the template for this group, replacing any in force, and the leads it counted go on the Writer's redo list."],
    ["Decline", "Nothing changes, and this wording is not proposed again."],
  ]);
  const approve = ag("tpl-app-open");
  assert.equal(approve.kind, "off");
  assert.match(approve.why, /^Goes to Peek at the next sweep\. An Approve is not changed here/);
  assert.ok(!/\bsent\b/i.test(approve.why) && !/\bsent\b/i.test(on.line), "nothing says sent while Peek has it open");
  assert.deepEqual(againOf(byId("tpl")), { kind: "off", why: "Sent to Peek on Nov 23: a change needs a new proposal." });
  assert.deepEqual(againOf(byId("tpl-replaced")), { kind: "none" });
});

test("a Decline still open on Peek becomes an Approve, kept with the earlier answer; refused once the sweep has sent it", async () => {
  const files = await fixture();
  const r = await decide("tpl-dec-open", { kind: "choose", choice: "Approve" }, "", { files, now: NOW, again: true });
  assert.ok(r.ok);
  assert.deepEqual([r.item.choice, r.item.earlier[0].choice], ["Approve", "Decline"]);
  // the sweep sent the Decline between the page and the click: the write is refused, the file and the log unchanged
  const files2 = await fixture();
  const doc = JSON.parse(await readFile(files2.items, "utf8"));
  doc.items.find((x: { id: string }) => x.id === "tpl-dec-open").template.status = "declined";
  await writeFile(files2.items, JSON.stringify(doc));
  const before = await readFile(files2.items, "utf8");
  const late = await decide("tpl-dec-open", { kind: "choose", choice: "Approve" }, "", { files: files2, now: NOW, again: true });
  assert.deepEqual(late, { ok: false, error: "Sent to Peek on Nov 23: a change needs a new proposal." });
  assert.equal(await readFile(files2.items, "utf8"), before);
  assert.equal(await readFile(files2.log, "utf8"), "");
});

test("page: the re-opened template card keeps its failed-checks lines and its what-happens text", () => {
  const box = readFileSync(new URL("../app/owner-decisions.tsx", import.meta.url), "utf8");
  const part = box.slice(box.indexOf("const answerBlock"), box.indexOf("const body = ("));
  assert.match(part, /if \(d\.template\) return <TemplateDetail id=\{d\.id\} t=\{d\.template\} outcomes=\{again\?\.answers \?\? TEMPLATE_OUTCOMES\} \{\.\.\.re\} \/>/);
  assert.match(box, /<ThinkAgain chose=\{again\.chose\} line=\{again\.line\} note=\{again\.note\}>/);
});
