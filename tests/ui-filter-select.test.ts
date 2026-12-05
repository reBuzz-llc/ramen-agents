import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { FilterSelect } from "../app/_ui/filter-select";

const options: [string, string][] = [["a", "Alpha (2)"], ["b", "Beta (1)"]];
const render = (value: string) => renderToStaticMarkup(createElement(FilterSelect, { label: "Place", value, onChange: () => {}, options }));

describe("FilterSelect", () => {
  it("renders the label, the Any option and the options", () => {
    const html = render("");
    expect(html).toContain(">Place</span>");
    expect(html).toContain('<option value="" selected="">Any</option>');
    expect(html).toContain('<option value="a">Alpha (2)</option>');
    expect(html).toContain('<option value="b">Beta (1)</option>');
    expect(html).not.toContain("border-accent");
  });
  it("marks the chosen value and turns the border accent", () => {
    const html = render("b");
    expect(html).toMatch(/<option value="b" selected="">Beta \(1\)<\/option>/);
    expect(html).toContain("border-accent");
  });
});

describe("FilterSelect users", () => {
  for (const f of ["app/leads/leads-view.tsx", "app/week/taken/[userId]/taken-view.tsx"]) {
    it(`${f} imports it and keeps no local copy`, () => {
      const src = readFileSync(f, "utf8");
      expect(src).toContain('import { FilterSelect } from "@/app/_ui/filter-select"');
      expect(src).not.toMatch(/function (Pick|FilterSelect)\b/);
      expect(src).not.toContain("<Pick ");
    });
  }
});
