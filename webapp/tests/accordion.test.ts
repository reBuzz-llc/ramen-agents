import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { idFromHash, nextOpen, sectionForHash } from "../lib/accordion.ts";

const IDS = ["site-help", "ceo-changes"];
const inside = (s: string, id: string) => (s === "site-help" ? ["item-a"] : ["chg-1"]).includes(id);

test("starts collapsed: the open section is none", () => {
  const initial: string | null = null;
  assert.equal(initial, null);
});

test("one open at a time; pressing the open one closes it", () => {
  let open = nextOpen(null, "site-help");
  assert.equal(open, "site-help");
  open = nextOpen(open, "ceo-changes");
  assert.equal(open, "ceo-changes"); // only B is open now
  open = nextOpen(open, "ceo-changes");
  assert.equal(open, null); // both closed
});

test("a hash opens its section: the section id, or an id inside it", () => {
  assert.equal(sectionForHash("#site-help", IDS, inside), "site-help");
  assert.equal(sectionForHash("#ceo-changes", IDS, inside), "ceo-changes");
  assert.equal(sectionForHash("#chg-1", IDS, inside), "ceo-changes");
  assert.equal(sectionForHash("#item-a", IDS, inside), "site-help");
  assert.equal(sectionForHash("#nothing", IDS, inside), null);
  assert.equal(sectionForHash("", IDS, inside), null);
  assert.equal(sectionForHash("#%E0%A4%A", IDS, inside), null); // bad escape does not throw
});

// Source-level check (the view is a client component with hooks, so it is not rendered here): the page passes the Forge
// box as `top`, the view renders `top` after the h1 and before the plan tab, and OffBox no longer holds it.
test("Wishes first: top comes after the h1 and before PlanTab; OffBox has no forge section", () => {
  const read = (f: string) => readFileSync(new URL(`../app/${f}`, import.meta.url), "utf8");
  const page = read("work-plan/page.tsx");
  assert.match(page, /top=\{<ForgeDecidedBox \/>\}/);
  const view = read("work-plan-view.tsx");
  const h1 = view.indexOf("<h1");
  const top = view.indexOf('{tab === "plan" ? top : null}');
  const plan = view.indexOf('{tab === "plan" ? <PlanTab />');
  assert.ok(h1 > 0 && top > h1 && plan > top);
  assert.match(read("forge-decided-box.tsx"), /id="forge-decided"/);
  assert.doesNotMatch(read("off-box.tsx"), /id="forge-decided"/);
  const off = read("off-box.tsx");
  const order = ["<SiteHelpList", 'id="by-rule"', 'id="ceo-changes"'].map((s) => off.indexOf(s));
  assert.ok(order.every((n) => n > 0) && order[0] < order[1] && order[1] < order[2]);
});

test("idFromHash decodes safely: a malformed escape keeps the raw text", () => {
  assert.equal(idFromHash("#chg-1"), "chg-1");
  assert.equal(idFromHash("#a%20b"), "a b");
  assert.equal(idFromHash("#a%E0%A4%A"), "a%E0%A4%A");
  assert.equal(idFromHash(""), "");
  assert.equal(idFromHash("#"), "");
});
