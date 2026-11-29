import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEBAPP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FONTS = path.join(WEBAPP, "app/fonts/jetbrains-mono");
const SUBSETS = ["latin", "latin-ext", "vietnamese", "greek", "cyrillic", "cyrillic-ext"];

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name.startsWith(".") ? [] : sources(p);
    return /\.(tsx?|css|mjs)$/.test(e.name) ? [p] : [];
  });
}

test("nothing in the dashboard asks Google Fonts at build or in the browser", () => {
  for (const dir of ["app", "lib", "components"].map((d) => path.join(WEBAPP, d)).filter(existsSync)) {
    for (const f of sources(dir)) {
      const text = readFileSync(f, "utf8");
      assert.doesNotMatch(text, /from "next\/font\/google"|fonts\.googleapis\.com|fonts\.gstatic\.com/, path.relative(WEBAPP, f));
    }
  }
});

test("the six JetBrains Mono files are in the app with their licence, each loaded in regular and bold with its range", () => {
  assert.match(readFileSync(path.join(FONTS, "OFL.txt"), "utf8"), /SIL Open Font License, Version 1\.1/);
  const layout = readFileSync(path.join(WEBAPP, "app/layout.tsx"), "utf8");
  for (const s of SUBSETS) {
    const file = path.join(FONTS, `${s}.woff2`);
    assert.ok(statSync(file).size > 1000, `${s}.woff2`);
    assert.equal(readFileSync(file).subarray(0, 4).toString("latin1"), "wOF2", `${s}.woff2 is a woff2 file`);
    const call = new RegExp(`localFont\\(\\{ src: \\[\\{ path: "\\./fonts/jetbrains-mono/${s}\\.woff2", weight: "400", style: "normal" \\}, \\{ path: "\\./fonts/jetbrains-mono/${s}\\.woff2", weight: "700", style: "normal" \\}\\][^\\n]*adjustFontFallback: false, declarations: \\[\\{ prop: "unicode-range"`);
    assert.match(layout, call, s);
  }
  // only latin preloads; the screens' variable lists the six in the order the browser tried Google's faces
  assert.equal((layout.match(/preload: false/g) ?? []).length, 5);
  assert.match(layout, /const SCREEN_FONT = \[JetBrainsMonoLatin, JetBrainsMonoLatinExt, JetBrainsMonoVietnamese, JetBrainsMonoGreek, JetBrainsMonoCyrillic, JetBrainsMonoCyrillicExt\]/);
  assert.match(layout, /"--font-screen": SCREEN_FONT/);
});
