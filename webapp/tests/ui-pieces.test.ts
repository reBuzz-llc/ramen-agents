import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";

type Render = (name: string, props: Record<string, unknown>, child?: string) => string;
let render: Render | null = null;
let uiModule: Record<string, (props: Record<string, unknown>) => { props: Record<string, unknown> }> = {};
async function html(name: string, props: Record<string, unknown>, child?: string): Promise<string> {
  if (!render) {
    const out = await build({
      stdin: {
        contents: [
          'import { createElement } from "react";',
          'import { renderToStaticMarkup } from "react-dom/server";',
          'import * as ui from "./app/ui.tsx";',
          "export const render = (name, props, child) => renderToStaticMarkup(createElement(ui[name], props, child));",
          "export const raw = (el) => renderToStaticMarkup(el);",
          "export const mod = ui;",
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
    const dir = await mkdtemp(path.join(tmpdir(), "ui-pieces-"));
    await writeFile(path.join(dir, "ui.cjs"), out.outputFiles[0].text);
    const loaded = createRequire(import.meta.url)(path.join(dir, "ui.cjs"));
    render = loaded.render as Render;
    uiModule = loaded.mod;
  }
  return render(name, props, child);
}

/** The markup with each class list sorted, so only the set of classes counts. */
const same = (s: string) => s.replace(/class="([^"]*)"/g, (_m, c: string) => `class="${c.split(/\s+/).filter(Boolean).sort().join(" ")}"`);

test("CountPill: the gray, orange and red capsules as they were", async () => {
  assert.equal(same(await html("CountPill", {}, "map links: 3 of 9")), same('<span class="rounded-full bg-fill-3 px-2 py-0.5 text-muted tabular-nums">map links: 3 of 9</span>'));
  assert.equal(same(await html("CountPill", { tone: "orange", title: "a\nb" }, "2 noted")), same('<span class="rounded-full bg-sys-orange/15 px-2 py-0.5 text-sys-orange tabular-nums" title="a\nb">2 noted</span>'));
  assert.equal(same(await html("CountPill", { tone: "red", className: "text-xs" }, "4")), same('<span class="rounded-full bg-sys-red px-2 py-0.5 text-xs font-bold text-white tabular-nums">4</span>'));
});

test("EmptyNote: the line as it was, in both sizes, with and without a margin", async () => {
  assert.equal(await html("EmptyNote", {}, "No requests yet."), '<p class="text-sm text-muted">No requests yet.</p>');
  assert.equal(await html("EmptyNote", { small: true, className: "mt-1" }, "Nothing approved on Peek is waiting."), '<p class="mt-1 text-xs text-muted">Nothing approved on Peek is waiting.</p>');
});

test("UsageMeter: the inline bar, the meter bar and the hatched estimate bar as they were", async () => {
  assert.equal(
    same(await html("UsageMeter", { inline: true, pct: 37, label: "Share of today's allowance used", className: "h-1.5 w-24 bg-fill", fill: "bg-accent" })),
    same('<span class="h-1.5 w-24 overflow-hidden rounded-full bg-fill" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="37" aria-label="Share of today&#x27;s allowance used"><span class="block h-full rounded-full bg-accent" style="width:37%"></span></span>'),
  );
  // the reports' share bar had no meter role, and still has none
  assert.equal(same(await html("UsageMeter", { inline: true, pct: 12, className: "h-1.5 w-20 bg-fill", fill: "bg-accent/75" })), same('<span class="h-1.5 w-20 overflow-hidden rounded-full bg-fill"><span class="block h-full rounded-full bg-accent/75" style="width:12%"></span></span>'));
  assert.equal(
    same(await html("UsageMeter", { pct: 81, label: "Tavily", className: "mt-1.5 h-1.5 bg-fill-3", fill: "bg-sys-red transition-[width] duration-700" })),
    same('<div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-fill-3" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="81" aria-label="Tavily"><div class="h-full rounded-full bg-sys-red transition-[width] duration-700" style="width:81%"></div></div>'),
  );
  const hatch = { backgroundImage: "repeating-linear-gradient(135deg,currentColor 0 2px,transparent 2px 5px)" };
  assert.equal(
    same(await html("UsageMeter", { pct: 40, label: "x", className: "mt-1.5 h-2 ring-1 ring-inset ring-line text-sys-gray", fill: " transition-[width] duration-700", fillStyle: hatch, "data-estimate-bar": "count" })),
    same('<div class="mt-1.5 overflow-hidden rounded-full h-2 ring-1 ring-inset ring-line text-sys-gray" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="40" aria-label="x" data-estimate-bar="count"><div class="h-full rounded-full  transition-[width] duration-700" style="width:40%;background-image:repeating-linear-gradient(135deg,currentColor 0 2px,transparent 2px 5px)"></div></div>'),
  );
});

test("ConfirmButton: the button as the confirm buttons had it (type, disabled, class, label)", async () => {
  assert.equal(
    same(await html("ConfirmButton", { ask: "Delete the Buffer key from this Mac?", onConfirm: () => {}, disabled: true, className: "pressable hit h-7" }, "Remove")),
    same('<button type="button" disabled="" class="pressable hit h-7">Remove</button>'),
  );
  assert.equal(
    same(await html("ConfirmButton", { ask: "Clear every alert in the list?", onConfirm: () => {}, className: "hit text-xs font-semibold text-accent" }, "Clear all")),
    same('<button type="button" class="hit text-xs font-semibold text-accent">Clear all</button>'),
  );
});

test("ConfirmButton: asks with window.confirm and calls onConfirm only on OK", async () => {
  await html("EmptyNote", {}, "x"); // loads the bundle
  const g = globalThis as unknown as { window?: { confirm: (s: string) => boolean } };
  const seen: string[] = [];
  let calls = 0;
  g.window = { confirm: (s) => (seen.push(s), seen.length === 2) };
  try {
    const el = uiModule.ConfirmButton({ ask: "Sure?", onConfirm: () => { calls++; }, children: "Go" });
    (el.props.onClick as () => void)();
    (el.props.onClick as () => void)();
  } finally {
    delete g.window;
  }
  assert.deepEqual(seen, ["Sure?", "Sure?"]);
  assert.equal(calls, 1);
});
