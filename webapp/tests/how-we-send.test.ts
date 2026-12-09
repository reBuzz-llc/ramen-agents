import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { build } from "esbuild";

const root = path.resolve(import.meta.dirname, "..");
const dir = mkdtempSync(path.join(tmpdir(), "how-we-send-"));
process.env.FAMILY_FILE = path.join(dir, "family.toml");

type Results = { ready: boolean; sending: { sent: number; repliesWeek: number; team?: string[] } };
type Card = { render: (results: Results) => string; SEND_TEAM: (() => Promise<string[]>) | null };

async function card(): Promise<Card> {
  const out = await build({
    stdin: {
      contents: [
        'import { createElement } from "react";',
        'import { renderToStaticMarkup } from "react-dom/server";',
        'import { HowWeSend } from "./app/ext-how-we-send.tsx";',
        'export { SEND_TEAM } from "./lib/ext-send-team.ts";',
        "export const render = (results) => renderToStaticMarkup(createElement(HowWeSend, { results }));",
      ].join("\n"),
      resolveDir: root,
      loader: "tsx",
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    jsx: "automatic",
    logLevel: "silent",
    write: false,
  });
  const file = path.join(dir, "card.cjs");
  writeFileSync(file, out.outputFiles[0].text);
  return createRequire(import.meta.url)(file) as Card;
}

const results = (team?: string[]): Results => ({ ready: true, sending: { sent: 3, repliesWeek: 1, ...(team ? { team } : {}) } });

test("the Leads tab renders the How we send card above the results", () => {
  const view = readFileSync(path.join(root, "app", "work-plan-view.tsx"), "utf8");
  const tab = view.slice(view.indexOf("function LeadsTab()"));
  const at = tab.indexOf("<HowWeSend results={d.results} />");
  assert.ok(at > 0, "LeadsTab renders HowWeSend");
  assert.ok(at < tab.indexOf("<ResultsPanel"), "the card sits above the results panel");
});

test("the card renders nothing where the install reads no senders, and the starter's steps and counts where it does", async () => {
  const { render, SEND_TEAM } = await card();
  if (!SEND_TEAM) {
    assert.equal(render(results(["Sam"])), "", "ours has no How we send card");
    return;
  }
  const html = render(results(["Sam", "Ana"]));
  assert.match(html, /<h2[^>]*>How we send \(Sam, Ana\)<\/h2>/);
  assert.match(html, />3<\/span> marked Email Sent/);
  assert.match(html, />1<\/span> answers in the last 7 days/);
  assert.equal(html.match(/<li>/g)?.length, 5, "the five sending steps");
  assert.match(html, /Set Status to &quot;Email Sent&quot;/);
  const waiting = render({ ready: false, sending: { sent: 0, repliesWeek: 0 } });
  assert.match(waiting, /<h2[^>]*>How we send<\/h2>/, "no names, no brackets");
  assert.doesNotMatch(waiting, /marked Email Sent/, "no counts before the board is read");
});

test("the starter's senders are the first names of the first-run team rows and the owner, each once", async (t) => {
  const { SEND_TEAM } = await card();
  if (!SEND_TEAM) return t.skip("ours reads no senders");
  writeFileSync(process.env.FAMILY_FILE!, ['[company]', 'owner = "Test Owner"', "", "[[team]]", 'name = "Test Owner"', "", "[[team]]", 'name = "Second Member"', ""].join("\n"));
  assert.deepEqual(await SEND_TEAM(), ["Test", "Second"]);
});
