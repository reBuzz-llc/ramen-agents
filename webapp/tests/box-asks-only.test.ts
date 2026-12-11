import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { markItemDone } from "../lib/owner-items.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
test("box: counts only what asks; CEO changes only while undoable; the Forge keeps open and Later; links to what left", () => {
  const box = read("app/owner-decisions.tsx");
  assert.match(box, /const title = `Decisions waiting for you \(\$\{toAnswer\.length \+ roster\.open\.length \+ forge\.open\.length\}\)/);
  assert.ok(!/for your information|SeenButton|helpPast/i.test(box), "no information-only row in the box");
  assert.match(box, /const undoList = changes\.filter\(\(c\) => undoable\.has\(c\.id\)\);/);
  assert.match(box, /\{undoList\.map\(\(c\) => \(\s*<CeoChangeRow key=\{c\.id\} c=\{c\} name=\{name\(c\.bot\)\} undoable \/>/);
  assert.ok(!/forge\.building|forge\.built|forge\.declined/.test(box), "decided wishes left the box");
  assert.match(box, /const forgeAny = forge\.open\.length \+ forge\.later\.length > 0;/);
  for (const href of ["/work-plan#ceo-changes", "/work-plan#forge-decided"]) assert.ok(box.includes(`href="${href}"`), href);
  assert.match(box, /\{BOX_LINKS\.map\(\(l\) => \(/, "this install's own lists (lib/ext-nav.ts)");
});

test("work plan: Site help, all CEO changes and the Forge's decided wishes under the plan tab only", () => {
  const off = read("app/off-box.tsx");
  assert.match(off, /<AccordionSection id="ceo-changes"/);
  const forgeBox = read("app/forge-decided-box.tsx");
  assert.match(forgeBox, /<section id="forge-decided"/);
  assert.match(off, /<SiteHelpList open=\{open\} box=\{box\} \/>/, "the site help list, where this install has one (app/ext-site-help-list.tsx)");
  assert.match(forgeBox, /\[\["Building", forge\.building\], \["Built", forge\.built\], \["No", forge\.declined\]\]/);
  assert.match(read("app/work-plan/page.tsx"), /extra=\{<OffBox \/>\}/);
  assert.match(read("app/work-plan-view.tsx"), /\{tab === "plan" \? extra : null\}/);
});

test("a persona item's close records keep or revert, when and who; a to-do gets no answer field", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "items-"));
  const file = path.join(dir, "owner-items.json");
  await writeFile(file, JSON.stringify({ items: [
    { id: "p1", ts: "2026-11-24T08:00:00", title: "Persona changed", bot: "lead-gen", section: "The cells", before: "old", status: "open" },
    { id: "p2", ts: "2026-11-24T08:00:00", title: "Persona changed", bot: "lead-gen", section: "The lead rule", before: "old", status: "open" },
    { id: "t1", ts: "2026-11-24T08:00:00", title: "Set the Mac to never sleep", status: "open" },
  ] }));
  const now = new Date(2026, 10, 24, 15, 0, 0).getTime();
  assert.deepEqual(await markItemDone("p1", { file, now, answer: { answer: "keep", by: "Owner" } }), { ok: true });
  assert.deepEqual(await markItemDone("p2", { file, now, answer: { answer: "revert", by: "Owner" } }), { ok: true });
  assert.deepEqual(await markItemDone("t1", { file, now, answer: { answer: "keep", by: "Owner" } }), { ok: true });
  const items = JSON.parse(await readFile(file, "utf8")).items;
  assert.deepEqual(items.map((i: Record<string, unknown>) => [i.id, i.status, i.answer, i.answered_at, i.answered_by]), [
    ["p1", "done", "keep", "2026-11-24T15:00:00", "Owner"],
    ["p2", "done", "revert", "2026-11-24T15:00:00", "Owner"],
    ["t1", "done", undefined, undefined, undefined],
  ]);
  const route = read("app/api/owner-items/route.ts");
  assert.match(route, /answer: body\.revert === true \? \("revert" as const\) : \("keep" as const\), by: \(await currentIdentity\(\)\)\.name/);
});
