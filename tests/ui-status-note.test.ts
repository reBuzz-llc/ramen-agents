import { existsSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StatusNote } from "@/app/_ui/status-note";

const html = (props: Record<string, unknown>, text = "Saved.") => renderToStaticMarkup(createElement(StatusNote, props as never, text));

describe("StatusNote", () => {
  it("renders a status paragraph with text-sm", () => {
    expect(html({})).toBe('<p role="status" class="text-sm">Saved.</p>');
  });
  it("adds className", () => {
    expect(html({ className: "mt-2" })).toBe('<p role="status" class="text-sm mt-2">Saved.</p>');
  });
  it("maps each tone to its colour class", () => {
    expect(html({ tone: "muted" })).toContain('class="text-sm text-muted"');
    expect(html({ tone: "bad", className: "mt-3" })).toContain('class="text-sm text-bad mt-3"');
    expect(html({ tone: "good" })).toContain('class="text-sm text-good"');
  });
  it("passes other attributes through", () => {
    const out = html({ "aria-live": "polite", "data-x": "1" });
    expect(out).toContain('aria-live="polite"');
    expect(out).toContain('data-x="1"');
    expect(out).toContain('role="status"');
  });
});

describe("moved files use StatusNote", () => {
  const files = [
    "app/follow-ups.tsx", "app/send-pack.tsx", "app/whatsapp-pack.tsx", "app/leads/follow-up-view.tsx", "app/_ui/lead-panel/lead-panel.tsx",
    "app/leads/sample-box.tsx", "app/samples/sample-cards.tsx", "app/settings/keys/keys-view.tsx", "app/settings/my-view/editor.tsx",
    "app/settings/treasure-hunt/treasure-view.tsx", "app/approvals/approvals-view.tsx",
  ];
  // a file the public copy leaves out is not there to check
  for (const f of files.filter((x) => existsSync(x))) {
    it(f, () => {
      const src = readFileSync(f, "utf8");
      expect(src).toContain('import { StatusNote } from "@/app/_ui/status-note"');
      expect(src).toContain("<StatusNote");
    });
  }
});
