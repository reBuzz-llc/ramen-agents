import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { PageHeader } from "../app/_ui/page-header";
import { pageLead, pageTitle } from "../lib/ui-classes";

describe("PageHeader", () => {
  it("renders the h1 and the lead side by side", () => {
    const html = renderToStaticMarkup(createElement(PageHeader, { title: "Approvals", lead: "Press to approve." }));
    expect(html).toBe(`<h1 class="${pageTitle}">Approvals</h1><p class="${pageLead}">Press to approve.</p>`);
  });
  it("omits the lead paragraph without a lead", () => {
    expect(renderToStaticMarkup(createElement(PageHeader, { title: "Files" }))).toBe(`<h1 class="${pageTitle}">Files</h1>`);
  });
  it("adds className, id and tabIndex to the h1", () => {
    const html = renderToStaticMarkup(createElement(PageHeader, { title: "T", lead: "L", id: "top", tabIndex: -1, className: "mt-2 scroll-mt-4" }));
    expect(html).toContain('<h1 id="top" tabindex="-1" class="' + pageTitle + ' mt-2 scroll-mt-4">T</h1>');
  });
  it("takes JSX in title and lead", () => {
    const html = renderToStaticMarkup(createElement(PageHeader, { title: createElement("em", null, "A"), lead: createElement("b", null, "B") }));
    expect(html).toContain("<em>A</em></h1>");
    expect(html).toContain("<b>B</b></p>");
  });
});

describe("pageTitle in source", () => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(n)) files.push(p);
    }
  };
  walk(join(__dirname, "..", "app"));
  it("no file under app/ writes the pageTitle classes inline", () => {
    const bad = files.filter((f) => readFileSync(f, "utf8").includes(pageTitle));
    expect(bad).toEqual([]);
  });
});
