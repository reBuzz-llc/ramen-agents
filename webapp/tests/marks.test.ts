import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { VerdictFile } from "../lib/provider-finds";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { SET_ON_DASHBOARD, withMark, withoutFindMark, withUnusableFinds } from "../lib/provider-finds.ts";
// @ts-expect-error TS5097 -- as above
import { onPublicPage as onPage, quickMark as quick, TICK_LINE, TICK_WORDS as words } from "../lib/provider-models.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { TEAM } from "../lib/ext-team.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { PUBLIC_LIST } from "../lib/ext-about.ts";

const EMPTY: VerdictFile = { version: 1, providers: [], tests: {} };
const NOW = new Date("2026-11-23T12:00:00Z");
const ok = (x: VerdictFile | string) => x as VerdictFile;
const mark = (verdict: "usable" | "unusable", publicNote: boolean, file = EMPTY) => ok(withMark(file, { name: "A", slug: "a", verdict, note: "why", publicNote }, NOW));
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("only the tick puts a mark on the public page, and the by-line never says Owner", () => {
  for (const v of ["usable", "unusable"] as const) {
    const on = mark(v, true).providers[0], off = mark(v, false).providers[0];
    assert.deepEqual([on.public_note, on.listed, on.by], [true, true, SET_ON_DASHBOARD], v);
    assert.deepEqual([off.public_note, off.listed, off.by], [false, false, SET_ON_DASHBOARD], v);
    assert.equal(onPage(on), true);
    assert.equal(onPage(off), false);
  }
  assert.equal(onPage({ verdict: "usable" }), true, "a row from before 860 stays on the page");
  assert.equal(onPage({ verdict: "rejected" }), false);
});

test("changing a mark keeps the terms switch", () => {
  const file: VerdictFile = { ...EMPTY, providers: [{ ...mark("usable", true).providers[0], terms_off: true }] };
  assert.equal(mark("usable", false, file).providers[0].terms_off, true);
  assert.equal("terms_off" in mark("usable", true).providers[0], false);
});

test("Undo stays for the quick Unusable alone, so a form's mark cannot be wiped from a row", () => {
  const form = mark("unusable", false);
  assert.equal(quick(form.providers[0]), false);
  assert.match(withoutFindMark(form, "a", "A") as string, /only a mark set on this tab/);
  const rows = [{ name: "B", slug: "b", found: "", endpoint: "", free: "", models: [], why: "", sources: [], kind: "model", hasKey: false, test: null, onFile: null, declined: null }];
  const q = ok(withUnusableFinds(EMPTY, rows as never, ["b"], "", NOW));
  assert.equal(quick(q.providers[0]), true);
  assert.equal(ok(withoutFindMark(q, "b", "B")).providers.length, 0);
});

test("both forms say the tick decides only the note; the verdict goes to the list either way", () => {
  assert.equal(words, "Include my note on the public free-API list");
  assert.equal(TICK_LINE, PUBLIC_LIST ? `The verdict goes to the list either way, once a day through ${TEAM.marketing}. Left unticked, the note stays here.` : "");
  for (const f of ["app/settings/providers/finds-view.tsx", "app/settings/providers/key-row-actions.tsx"]) {
    const src = read(f);
    assert.match(src, /\{TICK_WORDS\}/, f);
    assert.match(src, /\{TICK_LINE\}/, f);
    assert.doesNotMatch(src, /LEAVES_PAGE|data-leaves-page/, f);
    assert.doesNotMatch(src, /Show this note on |Note on the /, f);
  }
  assert.doesNotMatch(read("app/settings/providers/finds-view.tsx"), /startsWith\("the [a-z]+ page"\)/);
});
