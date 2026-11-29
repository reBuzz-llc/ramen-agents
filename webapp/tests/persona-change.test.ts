import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097
import { changedAt, commitFor, lineChanges, personaChange, suggestionOf } from "../lib/persona-change.ts";

test("the lines that changed, whitespace aside and blank lines ignored", () => {
  assert.deepEqual(lineChanges("a\n  b  \n\nc", "a\nb\nd\n"), { removed: ["c"], added: ["d"] });
  assert.deepEqual(lineChanges("same", " same "), { removed: [], added: [] });
});

test("when it changed: the title's clock time on the item's day, or the day before when that is later", () => {
  assert.equal(changedAt("2026-11-16T17:17", "persona Lead Gen, section 'x' changed outside a CEO change at 14:06: keep"), "2026-11-16T14:06");
  assert.equal(changedAt("2026-11-17T00:30", "... changed at 23:50: keep"), "2026-11-16T23:50");
  assert.equal(changedAt("2026-11-16T17:17", "no time here"), "2026-11-16T17:17");
});

test("the suggestion: our own commit -> Keep, naming the commit; none -> look first", () => {
  const k = suggestionOf({ hash: "0a1b2c3", at: "11-16 13:14", subject: "tighten the lead rule ..." });
  assert.equal(k.suggest, "keep");
  assert.match(k.why, /made by a commit .*0a1b2c3, 11-16 13:14.*Revert would undo it/);
  assert.equal(suggestionOf(null).suggest, "look");
});

// git log -p as it really prints: a record separator before each commit, and the patch's own "@@" hunk headers
const LOG = [
  "\x1e4d5e6f7\t11-16 13:52\tadjust the ordering rule",
  "diff --git a/lead-gen/persona.md b/lead-gen/persona.md",
  "@@ -10,3 +10,4 @@ ## Quality first",
  "+Order: no website or a broken one first",
  "\x1e0a1b2c3\t11-16 13:14\ttighten the lead rule",
  "@@ -40,2 +40,3 @@ ## The lead rule",
  "+- For a business with no website, the evidence may also be: the search page you ran",
].join("\n");

test("the commit that wrote the new wording: the latest whose patch adds one of its lines, hunk headers and all", async () => {
  const git = async () => LOG;
  const c = await commitFor("lead-gen", "2026-11-16T14:06", ["- For a business with no website, the evidence may also be: the search page you ran"], git);
  assert.deepEqual(c, { hash: "0a1b2c3", at: "11-16 13:14", subject: "tighten the lead rule" });
  assert.equal(await commitFor("lead-gen", "2026-11-16T14:06", ["a line no commit wrote"], git), null);
  assert.equal(await commitFor("lead-gen", "not a time", ["x"], git), null);
});

test("an item end to end: the section as it is now, its changed lines, the commit, Keep", async () => {
  const bots = await mkdtemp(path.join(tmpdir(), "persona-change-"));
  await mkdir(path.join(bots, "lead-gen"));
  await writeFile(path.join(bots, "lead-gen", "persona.md"), "# Lead Gen\n\n## The lead rule\nkeep this\n- For a business with no website, the evidence may also be: the search page you ran\n\n## Next\nx\n");
  const c = await personaChange(
    { ts: "2026-11-16T17:17", title: "persona Lead Gen, section 'The lead rule' changed outside a CEO change at 14:06: keep (say so) or revert", persona: { bot: "lead-gen", section: "The lead rule", before: "keep this\nits Facebook page counts\n" } },
    { bots, git: async () => LOG },
  );
  assert.deepEqual(c.removed, ["its Facebook page counts"]);
  assert.equal(c.added.length, 1);
  assert.equal(c.commit?.hash, "0a1b2c3");
  assert.equal(c.suggest, "keep");
  // the section gone: look first, and Revert would bring it back
  const gone = await personaChange({ ts: "2026-11-16T17:17", title: "x at 14:06", persona: { bot: "lead-gen", section: "Missing", before: "a" } }, { bots, git: async () => LOG });
  assert.equal(gone.suggest, "look");
});
