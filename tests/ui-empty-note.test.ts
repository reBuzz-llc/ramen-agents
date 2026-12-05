import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { EmptyNote } from "../app/_ui/empty-note";

const classesOf = (html: string) => new Set((/class="([^"]*)"/.exec(html)?.[1] ?? "").split(" ").filter(Boolean));
const render = (props: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(EmptyNote, props as never, "Nothing here"));

describe("EmptyNote", () => {
  it("renders the default panel", () => {
    const html = render();
    expect(html.startsWith("<p ")).toBe(true);
    expect(html).toContain(">Nothing here</p>");
    expect(classesOf(html)).toEqual(new Set(["rounded-xl", "bg-panel", "p-4", "text-sm", "text-muted"]));
  });
  it("takes pad, round, border and className", () => {
    expect(classesOf(render({ pad: "p-6" }))).toEqual(new Set(["rounded-xl", "bg-panel", "p-6", "text-sm", "text-muted"]));
    expect(classesOf(render({ pad: "px-3 py-2" }))).toContain("py-2");
    expect(classesOf(render({ round: "rounded-2xl" }))).toContain("rounded-2xl");
    expect(classesOf(render({ round: "rounded-lg" }))).not.toContain("rounded-xl");
    expect(classesOf(render({ border: true }))).toEqual(new Set(["rounded-xl", "border", "border-line", "bg-panel", "p-4", "text-sm", "text-muted"]));
    expect(classesOf(render({ className: "mt-4" }))).toContain("mt-4");
  });
  it("passes data and role attributes through", () => {
    const html = render({ "data-x": "1", role: "status" });
    expect(html).toContain('data-x="1"');
    expect(html).toContain('role="status"');
  });
});

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== "_ui" && name !== "node_modules") walk(p, out); }
    else if (/\.tsx$/.test(name)) out.push(p);
  }
  return out;
}

describe("empty-note copies", () => {
  it("no <p> outside app/_ui carries the base empty-note class set", () => {
    const base = ["rounded-xl", "bg-panel", "p-4", "text-sm", "text-muted"];
    const bad: string[] = [];
    for (const f of walk(join(__dirname, "..", "app"))) {
      for (const m of readFileSync(f, "utf8").matchAll(/<p\b[^>]*?className="([^"]*)"/g)) {
        const set = new Set(m[1].split(/\s+/).filter((c) => !/^m[tbxylr]?-/.test(c)));
        if (set.size === base.length && base.every((c) => set.has(c))) bad.push(f);
      }
    }
    expect(bad).toEqual([]);
  });
});
