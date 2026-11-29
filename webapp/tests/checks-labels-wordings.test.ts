import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { reasonLabel } from "../lib/checks.ts";

test("11-25: the new wordings read as before, or with their own label", () => {
  const r = (v: string, a = "") => reasonLabel(`rejected: ${v}`, a);
  assert.equal(r("Done already: the note 'Springfield pizzerias' is already kept; nothing to add until something changes. Next: add to it.", "note"), "Wrote a note that already exists");
  assert.equal(r("Done already: that post is already kept in the room; nothing to add until something changes. Next: wait.", "message"), "Posted the same thing in the room again");
  assert.equal(r("Done already today: the Leads board rows are in your prompt (told at 10:12); a web search cannot reach them.", "search"), "Tried to open the Leads board on the web; its rows are in its prompt");
  assert.equal(r("Nobody sets a task's status: a task is a note to the team. Next: add what changed to its details.", "update_task"), "Tried to set a task's status");
  assert.equal(r("Done already today: you asked Lead Enricher this and it answered at 09:40; the answer is in your inbox's done messages. This ask is done for today in any wording.", "message"), "Asked a colleague something it had already answered");
  // the old wordings
  assert.equal(r("Done already: the note 'Springfield pizzerias' exists. Next: add to it."), "Wrote a note that already exists");
  assert.equal(r("Done already: you posted that in the room. Next: wait for a reply."), "Posted the same thing in the room again");
  assert.equal(r("Validator rules: MG07: you asked Lead Enricher this on 2026-11-17 and it answered; This ask is done for today in any wording."), "Asked a colleague something it had already answered");
});
