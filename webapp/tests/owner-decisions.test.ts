import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { decide, parseItems, partition } from "../lib/owner-decisions.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { noticeAgain } from "../lib/ext-notice-kinds.ts";
const HAS_NOTICES = noticeAgain({ kind: "site-focus", status: "decided" }, "x") !== null;

const NOW = new Date(2026, 9, 31, 10, 0, 0).getTime();
const doc = () => ({
  version: 1,
  items: [
    { id: "d-clean", since: "2026-10-31", text: "Clean-up: remove the list?", options: ["Remove as recommended", "Keep everything"], link: { label: "Read the inventory", href: "/settings/reports" }, status: "open", extra: "kept" },
    { id: "d-mac", since: "2026-10-29", text: "Mac set to never sleep?", options: ["Done: set to never sleep"], status: "open" },
    { id: "d-okr", since: "2026-10-29", text: "Approve the OKR?", options: ["Approve as written"], status: "open" },
    { id: "d-old", since: "2026-09-01", text: "Old one", options: [], status: "decided", choice: "x", decided_at: "2026-09-02T09:00:00" },
    { id: "d-later", since: "2026-10-28", text: "Snoozed", options: [], status: "later", wake: "2026-11-02T09:00:00" },
    { id: "d-woke", since: "2026-10-27", text: "Woke up", options: [], status: "later", wake: "2026-10-31T09:00:00" },
    { id: 7, text: "malformed" },
  ],
});

async function fixture() {
  const dir = await mkdtemp(path.join(tmpdir(), "decisions-"));
  const files = { items: path.join(dir, "owner-decisions.json"), log: path.join(dir, "owner-decisions-log.jsonl") };
  await writeFile(files.items, JSON.stringify(doc()));
  return files;
}

test("decisions: what the box renders: open items (a later one again once awake), decided in the last 30 days", () => {
  const items = parseItems(JSON.stringify(doc()));
  assert.equal(items.length, 6, "the malformed item is left out");
  const { open, decided } = partition(items, NOW);
  assert.deepEqual(open.map((d: { id: string }) => d.id), ["d-clean", "d-mac", "d-okr", "d-woke"]);
  assert.deepEqual(open[0].options, ["Remove as recommended", "Keep everything"]);
  assert.deepEqual(open[0].link, { label: "Read the inventory", href: "/settings/reports" });
  assert.deepEqual(decided, [], "a decision from September is past the 30 days");
  assert.deepEqual(parseItems("not json"), []);
});

test("decisions: choose an option, with a note; the log gets the record; a second answer is refused", async () => {
  const files = await fixture();
  const r = await decide("d-clean", { kind: "choose", choice: "Remove as recommended" }, "  but keep the CSVs  ", { files, now: NOW });
  assert.ok(r.ok);
  const saved = JSON.parse(await readFile(files.items, "utf8"));
  const it = saved.items[0];
  assert.deepEqual([it.status, it.choice, it.note, it.decided_at, it.extra], ["decided", "Remove as recommended", "but keep the CSVs", "2026-10-31T10:00:00", "kept"]);
  assert.equal(saved.items.length, 7, "the malformed item is kept in the file");
  const log = (await readFile(files.log, "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(log, [{ id: "d-clean", status: "decided", choice: "Remove as recommended", note: "but keep the CSVs", decided_at: "2026-10-31T10:00:00", text: "Clean-up: remove the list?" }]);
  const { open, decided } = partition(parseItems(JSON.stringify(saved)), NOW);
  assert.ok(!open.some((d: { id: string }) => d.id === "d-clean"), "a decided item leaves the box");
  assert.equal(decided[0].id, "d-clean", "and shows under Show decided");
  const again = await decide("d-clean", { kind: "done" }, "", { files, now: NOW });
  assert.deepEqual(again, { ok: false, error: "already answered" });
  assert.deepEqual(await decide("d-mac", { kind: "choose", choice: "Something else" }, "", { files, now: NOW }), { ok: false, error: "not one of its options" });
  assert.deepEqual(await decide("nope", { kind: "done" }, "", { files, now: NOW }), { ok: false, error: "no such decision" });
});

test("decisions: Done; Later hides it for three days with a wake time, then it is back", async () => {
  const files = await fixture();
  assert.ok((await decide("d-mac", { kind: "done" }, "", { files, now: NOW })).ok);
  assert.ok((await decide("d-okr", { kind: "later" }, "after the weekend", { files, now: NOW })).ok);
  const saved = JSON.parse(await readFile(files.items, "utf8"));
  const okr = saved.items.find((d: { id: string }) => d.id === "d-okr");
  assert.deepEqual([okr.status, okr.wake, okr.note], ["later", "2026-11-03T10:00:00", "after the weekend"]);
  assert.equal(saved.items.find((d: { id: string }) => d.id === "d-mac").status, "done");
  const items = parseItems(JSON.stringify(saved));
  assert.ok(!partition(items, NOW).open.some((d: { id: string }) => d.id === "d-okr"), "hidden now");
  assert.ok(partition(items, NOW + 3 * 86400e3).open.some((d: { id: string }) => d.id === "d-okr"), "back after three days");
  const log = (await readFile(files.log, "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(log.map((l: { id: string; status: string; wake?: string }) => [l.id, l.status, l.wake ?? ""]), [["d-mac", "done", ""], ["d-okr", "later", "2026-11-03T10:00:00"]]);
  // Later, then an answer once it is back: the wake time goes
  assert.ok((await decide("d-okr", { kind: "choose", choice: "Approve as written" }, "", { files, now: NOW + 4 * 86400e3 })).ok);
  const after = JSON.parse(await readFile(files.items, "utf8")).items.find((d: { id: string }) => d.id === "d-okr");
  assert.deepEqual([after.status, after.wake], ["decided", undefined]);
});

test("decisions: the older shape (ts, from, title; open or answered) shows like the dashboard's", () => {
  const text = JSON.stringify({
    version: 1,
    items: [
      { id: "d-site-contact-card", ts: "2026-11-05T14:51:04", from: "engine", title: "The site's Contact page?", options: ["Keep the card", "Remove it"], status: "open" },
      { id: "d-judge-trial-night", ts: "2026-10-30T13:43:59", from: "engine", title: "14B judge trial night?", options: ["Yes"], status: "open" },
      { id: "d-answered", ts: "2026-10-30T07:48:24", from: "engine", title: "Which row to keep?", options: ["Keep A", "Keep B"], status: "answered", answer: "Keep A", answered_at: "2026-10-30T14:41:16" },
      { id: "d-no-words", ts: "2026-10-30T07:48:24", status: "open" },
    ],
  });
  const items = parseItems(text);
  assert.deepEqual(items.map((d) => d.id), ["d-site-contact-card", "d-judge-trial-night", "d-answered"]); // no title and no text: left out
  const { open, decided } = partition(items, NOW);
  assert.deepEqual(open.map((d) => [d.id, d.since, d.text]), [
    ["d-site-contact-card", "2026-11-05", "The site's Contact page?"],
    ["d-judge-trial-night", "2026-10-30", "14B judge trial night?"],
  ]);
  assert.deepEqual(decided.map((d) => [d.id, d.choice, d.decided_at]), [["d-answered", "Keep A", "2026-10-30T14:41:16"]]);
});

test("decisions: a site-help item shows its title, date, why, last 3 refusals and the refused page", { skip: !HAS_NOTICES }, () => {
  const items = parseItems(JSON.stringify({ items: [
    { id: "h1", kind: "site-help", title: "A member needs help on Maple Grill", why: "no passing page for 2 days", last_refusals: ["a", "b", "c", "d"], refused_page: "example-member/workspace/sites/maple-grill/refused/20261118-135522.html", note: "", at: "2026-11-19T13:46:00", status: "open" },
    { id: "h2", kind: "site-help", title: "Bad path", refused_page: "../../etc/passwd", at: "2026-11-19T13:46:00", status: "open" },
    { id: "d1", since: "2026-11-19", text: "Other", options: [], status: "open" },
  ] }));
  const [h1, h2, d1] = items;
  assert.equal(h1.text, "A member needs help on Maple Grill");
  assert.equal(h1.since, "2026-11-19", "the date comes from at");
  assert.equal(h1.status, "open");
  assert.deepEqual(h1.help, { why: "no passing page for 2 days", refusals: ["b", "c", "d"], page: "example-member/workspace/sites/maple-grill/refused/20261118-135522.html" });
  assert.equal(h2.help?.page, "", "only a path under sites/<slug>/refused/ is shown");
  assert.equal(d1.help, null);
});

test("decisions: a template item offers Approve and Decline, never Done; its channel, rules and both texts are read", async () => {
  const tpl = (id: string, channel: string, failed: unknown[]) => ({
    id, kind: "template", status: "open", since: "2026-11-19T07:49:17.257Z",
    title: "New template from Jordan: use it for the other 42 no-website leads?",
    template: { group: "Basic Site", channel, lead_name: "Harbor Clothiers", edited_by: "Jordan", count: 42, before: "Hello Harbor Clothiers,\r\nwe noticed", after: "Hello Harbor Clothiers, after", template: "Hello <business>,\n\nwe have created one", failed_rules: failed },
  });
  const dir = await mkdtemp(path.join(tmpdir(), "decisions-"));
  const files = { items: path.join(dir, "owner-decisions.json"), log: path.join(dir, "owner-decisions-log.jsonl") };
  await writeFile(files.items, JSON.stringify({ version: 1, items: [tpl("t-wa", "whatsapp", []), tpl("t-em", "email", [{ rule: "OW04", detail: "contact details in the draft" }, { nope: 1 }])] }));
  const [wa, em] = parseItems(await readFile(files.items, "utf8"));
  assert.equal(wa.text, "New WhatsApp template from Jordan: use it for the other 42 no-website leads?");
  assert.equal(em.text, "New email template from Jordan: use it for the other 42 no-website leads?");
  assert.deepEqual(wa.options, ["Approve", "Decline"]);
  assert.equal(wa.done, false);
  assert.deepEqual(wa.template, { channel: "whatsapp", group: "Basic Site", lead: "Harbor Clothiers", by: "Jordan", count: 42, before: "Hello Harbor Clothiers,\nwe noticed", text: "Hello <business>,\n\nwe have created one", rules: [], uplifted: null, peek: "" });
  assert.deepEqual(em.template?.rules, [{ rule: "OW04", detail: "contact details in the draft" }], "a rule without a name is left out");
  const ordinary = parseItems(JSON.stringify(doc()))[0];
  assert.equal(ordinary.done, true);
  assert.equal(ordinary.template, null);

  const refused = await decide("t-wa", { kind: "done" }, "", { files, now: NOW });
  assert.deepEqual(refused, { ok: false, error: "answer Approve or Decline: Done does not reach the Validator" });
  const yes = await decide("t-wa", { kind: "choose", choice: "Approve" }, "looks good", { files, now: NOW });
  assert.ok(yes.ok);
  const raw = JSON.parse(await readFile(files.items, "utf8")).items[0];
  assert.equal(raw.status, "decided");
  assert.equal(raw.choice, "Approve", "the choice the Validator reads");
  assert.equal(raw.options, undefined, "the file keeps the Validator's shape");
  assert.equal(raw.title, "New template from Jordan: use it for the other 42 no-website leads?", "the title in the file is not rewritten");
  const later = await decide("t-em", { kind: "later" }, "", { files, now: NOW });
  assert.ok(later.ok);
});

test("decisions: a template item uplifted after the person's edit carries when and by whom", () => {
  const item = (t: Record<string, unknown>) => JSON.stringify({ items: [{ id: "t", kind: "template", status: "open", title: "New template from Jordan: use it?", template: { channel: "email", group: "SMB Website Care Retainer", edited_by: "Jordan", template: "Hi <business>", ...t } }] });
  assert.deepEqual(parseItems(item({ uplifted_at: "2026-11-20T16:00:00.000Z", uplifted_by: "the dashboard, on the owner's choice" }))[0].template?.uplifted, { at: "2026-11-20T16:00:00.000Z", by: "the dashboard, on the owner's choice" });
  assert.deepEqual(parseItems(item({ uplifted_at: "2026-11-20T16:00:00.000Z", uplifted_by: "" }))[0].template?.uplifted, { at: "2026-11-20T16:00:00.000Z", by: "" });
  assert.equal(parseItems(item({ uplifted_at: null }))[0].template?.uplifted, null);
});
