import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RouteLoading, Skeleton } from "@/app/_ui/route-loading";

describe("RouteLoading", () => {
  it("renders the bars and the loader with the label", () => {
    const html = renderToStaticMarkup(createElement(RouteLoading, { label: "Loading the week…" }));
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("space-y-4");
    expect((html.match(/animate-pulse/g) ?? []).length).toBe(4);
    expect(html).toContain("h-7 w-48 rounded-lg bg-panel");
    expect(html).toContain("h-28 rounded-xl border border-line bg-panel");
  });
  it("Skeleton adds animate-pulse to its classes", () => {
    expect(renderToStaticMarkup(createElement(Skeleton, { className: "h-4 bg-panel" }))).toBe('<div class="animate-pulse h-4 bg-panel"></div>');
  });
  it.each(["app/loading.tsx", "app/settings/loading.tsx", "app/week/loading.tsx"])("%s uses RouteLoading", (f) => {
    expect(readFileSync(f, "utf8")).toContain("<RouteLoading label=");
  });
});
