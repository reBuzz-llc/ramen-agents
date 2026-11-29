import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("a call with no part and no since gets a 400, never the whole work plan", () => {
  const r = read("app/api/work-plan/route.ts");
  const get = r.slice(r.indexOf("export async function GET"), r.indexOf("export async function PUT"));
  assert.match(get, /say which part[\s\S]*status: 400/);
  assert.doesNotMatch(get, /\.\.\.cards, past/);
  for (const part of ["plan", "past", "leads", "checks"]) assert.match(get, new RegExp(`part === "${part}"`), part);
  assert.match(get, /searchParams\.get\("since"\)/);
});

test("every page's poll names its part", () => {
  const v = read("app/work-plan-view.tsx");
  const polls = [...v.matchAll(/usePoll<[^\n]*?>\("(work-plan[^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(polls.sort(), ["work-plan?part=checks", "work-plan?part=leads", "work-plan?part=plan"]);
  assert.match(read("app/past-rows-view.tsx"), /usePoll<Wire>\(`work-plan\?part=past-page&offset=0/);
  assert.match(read("app/past-tab.tsx"), /usePoll<Board>\("work-plan\?part=past-board"/);
  assert.match(read("app/work-plan-shortcut.tsx"), /\/api\/work-plan\?since=/);
});

test("the unused sheet and marquee and their styles are gone", () => {
  for (const f of ["app/sheet.tsx", "app/marquee.tsx"]) assert.equal(existsSync(new URL(`../${f}`, import.meta.url)), false, f);
  assert.doesNotMatch(read("app/globals.css"), /sheet-up|fade-in|marquee/);
  const css = read("app/globals.css");
  assert.equal(css.split("{").length, css.split("}").length, "the stylesheet's braces still balance");
});
