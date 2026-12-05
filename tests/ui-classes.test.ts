import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { panel } from "../lib/ui-classes";

const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? sources(p) : /\.tsx?$/.test(n) ? [p] : [];
  });

describe("panel", () => {
  it("is the bordered card shell", () => {
    expect(new Set(panel.split(" "))).toEqual(new Set(["rounded-xl", "border", "border-line", "bg-panel"]));
  });
  it("is never shadowed: a file with its own `panel` (a state, a prop) imports the class under another name", () => {
    // `${panel}` in a scope where panel is a lead id or a flag would print that value as a class and drop the border
    const local = /(?:const|let|var)\s+\[?\s*panel\b|(?<!\$)[({,]\s*panel\s*[,})=:]/;
    const plain = /import\s*\{[^}]*\bpanel\b(?!\s+as)[^}]*\}\s*from\s*"@\/lib\/ui-classes"/;
    const hits = sources("app").filter((f) => {
      const src = readFileSync(f, "utf8");
      return plain.test(src) && local.test(src.replace(plain, ""));
    });
    expect(hits).toEqual([]);
  });
  it("is not written out in a className string under app/ any more", () => {
    const run = /(?:className=|const \w+ = )"[^"\n]*rounded-xl border border-line bg-panel(?![/\w-])/;
    // route-loading's Skeleton keeps the literal (its test checks the rendered run); h-11 lines are inputs, not cards.
    const hits = sources("app").filter((f) => !f.includes("route-loading") && readFileSync(f, "utf8").split("\n").some((l) => run.test(l) && !l.includes("h-11")));
    expect(hits).toEqual([]);
  });
});
