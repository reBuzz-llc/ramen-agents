import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { Badge, BADGE_TONE } from "../app/_ui/badge";
import { Chip, CHIP } from "../app/leads/chip";

const classesOf = (html: string) => new Set((/class="([^"]*)"/.exec(html)?.[1] ?? "").split(" ").filter(Boolean));
const BASE = ["inline-block", "rounded-full", "px-2", "py-0.5", "text-xs", "whitespace-nowrap"];

describe("Badge", () => {
  for (const [tone, cls] of Object.entries(BADGE_TONE)) {
    it(`renders tone ${tone}`, () => {
      const html = renderToStaticMarkup(createElement(Badge, { tone: tone as keyof typeof BADGE_TONE } as never, "Word"));
      expect(html.startsWith("<span ")).toBe(true);
      expect(html).toContain(">Word</span>");
      expect(classesOf(html)).toEqual(new Set([...BASE, ...cls.split(" ").filter(Boolean)]));
    });
  }
  it("adds className and passes attributes", () => {
    const html = renderToStaticMarkup(createElement(Badge, { tone: "good", className: "ml-1", "data-x": "1" } as never, "A"));
    expect(classesOf(html).has("ml-1")).toBe(true);
    expect(html).toContain('data-x="1"');
  });
});

describe("Chip", () => {
  it("keeps its colour map and renders a badge", () => {
    expect(CHIP).toBe(BADGE_TONE);
    expect(classesOf(renderToStaticMarkup(createElement(Chip, { status: "Replied" })))).toContain("rounded-full");
    expect(renderToStaticMarkup(createElement(Chip, { status: null }))).toBe("");
  });
});

describe("moved files", () => {
  it("use Badge and no longer hold the pill classes", () => {
    for (const f of ["app/leads/chip.tsx", "app/leads/lead-table.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src).toContain("_ui/badge");
      expect(src).not.toContain("rounded-full px-2 py-0.5");
    }
  });
});
