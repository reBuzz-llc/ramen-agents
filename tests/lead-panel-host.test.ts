import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { leadInLink, OpenLead } from "../app/_ui/lead-panel/host";

const ID = "0b9f2f3e-5c1a-4c8e-9a53-1f2d3e4a5b6c";
const src = (f: string) => readFileSync(f, "utf8");

describe("leadInLink", () => {
  it("gives the id of a lead link", () => {
    expect(leadInLink(`/leads?lead=${ID}`)).toBe(ID);
    expect(leadInLink(`/leads?tab=board&lead=${ID}`)).toBe(ID);
  });
  it("gives null for anything else", () => {
    for (const l of ["/leads", "/leads?lead=x", `/samples?lead=${ID}`, `https://other.example/leads?lead=${ID}`, `//evil.example/leads?lead=${ID}`, null]) expect(leadInLink(l)).toBeNull();
  });
});

describe("pages leave the panel to the host", () => {
  const read = (f: string) => readFileSync(f, "utf8");
  it("the host has no own-panel exception", () => {
    expect(read("app/_ui/lead-panel/host.tsx")).not.toContain("OWN_PANEL");
  });
  for (const f of ["app/leads/leads-view.tsx", "app/week/taken/[userId]/taken-view.tsx"]) {
    it(`${f} keeps no panel of its own and registers with the host`, () => {
      const src = read(f);
      expect(src).not.toMatch(/<Drawer|<LeadPanel/);
      expect(src).toContain("useLeadPanelPage");
      expect(src).toContain("useOpenLead");
    });
  }
});

describe("OpenLead", () => {
  it("renders a link to the lead with the given class and text", () => {
    const html = renderToStaticMarkup(createElement(OpenLead, { id: ID, className: "x y" } as React.ComponentProps<typeof OpenLead>, "Open lead"));
    expect(html).toBe(`<a href="/leads?lead=${ID}" class="x y" data-open-lead="true">Open lead</a>`);
  });
});

describe("opening links use OpenLead", () => {
  const files: [string, RegExp][] = [
    ["app/follow-ups.tsx", /\/leads\?tab=board&lead=/],
    ["app/send-pack.tsx", /\/leads\?tab=board&lead=/],
    ["app/whatsapp-pack.tsx", /\/leads\?tab=board&lead=/],
    ["app/waiting-other.tsx", /\/leads\?tab=board&lead=/],
    ["app/samples-to-make.tsx", /leadPath\(/],
    ["app/leads/already-sent/already-sent-view.tsx", /\/leads\/\$\{/],
    ["app/samples/sample-cards.tsx", /href=\{c\.leadHref\}/],
    ["app/week/person-activity.tsx", /<Link href=\{l\.href\}[^>]*>\s*\{l\.text\}\s*<\/Link>\s*\)\s*:\s*\(\s*<span/],
  ];
  for (const [f, old] of files) {
    it(f, () => {
      const s = src(f);
      expect(s).toContain("OpenLead");
      expect(s).not.toMatch(old);
    });
  }
  it("the layout hosts the panel for a signed-in person only, and the bell uses the host", () => {
    const l = src("app/layout.tsx");
    expect(l).toContain("<WithLeadPanel who={who && who.acked ? who : null}>");
    expect(l).toMatch(/if \(!who\) return <>\{children\}<\/>;\s*return <LeadPanelHost/);
    const b = src("app/bell.tsx");
    expect(b).toContain("leadInLink");
    expect(b).toContain("useOpenLead");
  });
});

describe("one lead panel", () => {
  it("no file outside app/_ui/lead-panel renders the panel or defines its own Drawer", () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(`${d}/${n}`).isDirectory() ? walk(`${d}/${n}`) : /\.tsx?$/.test(n) ? [`${d}/${n}`] : []));
    const own = walk("app").filter((f) => !f.startsWith("app/_ui/lead-panel/")).filter((f) => /<(Drawer|LeadPanel)\b|function Drawer\b|aria-modal="true"[^>]*aria-label=\{String\(lead/.test(readFileSync(f, "utf8")));
    expect(own).toEqual([]);
  });
});
