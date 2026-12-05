import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { attachDismiss } from "@/app/_ui/use-dismiss";

// The test environment is node (no DOM), so the plain attachDismiss is tested on fake event targets,
// and the moved sites are checked as source.
function fake() {
  const l = new Map<string, Set<(e: Event) => void>>();
  return {
    addEventListener: (t: string, f: (e: Event) => void) => void (l.get(t) ?? l.set(t, new Set()).get(t)!).add(f),
    removeEventListener: (t: string, f: (e: Event) => void) => void l.get(t)?.delete(f),
    fire: (t: string, e: object) => l.get(t)?.forEach((f) => f(e as Event)),
    count: (t: string) => l.get(t)?.size ?? 0,
  };
}

describe("attachDismiss", () => {
  it("Escape closes, other keys do not, and refocus happens after the close", () => {
    const win = fake(), doc = fake(), order: string[] = [];
    const refocus = { current: { focus: () => order.push("focus") } as unknown as HTMLElement };
    attachDismiss(() => order.push("close"), { refocus }, win, doc);
    win.fire("keydown", { key: "a" });
    expect(order).toEqual([]);
    win.fire("keydown", { key: "Escape" });
    expect(order).toEqual(["close", "focus"]);
  });
  it("keyOn document listens on the document, not the window", () => {
    const win = fake(), doc = fake(), close = vi.fn();
    attachDismiss(close, { keyOn: "document" }, win, doc);
    expect(win.count("keydown")).toBe(0);
    doc.fire("keydown", { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
  });
  it("an outside press closes only with a ref, and not when inside; no pointer listener without a ref", () => {
    const win = fake(), doc = fake(), close = vi.fn();
    attachDismiss(close, {}, win, doc);
    expect(doc.count("pointerdown")).toBe(0);
    const inside = {}, outside = {};
    const ref = { current: { contains: (n: unknown) => n === inside } as unknown as HTMLElement };
    attachDismiss(close, { ref }, win, doc);
    doc.fire("pointerdown", { target: inside });
    expect(close).not.toHaveBeenCalled();
    doc.fire("pointerdown", { target: outside });
    expect(close).toHaveBeenCalledTimes(1);
  });
  it("the returned function removes every listener, and an outside press does not refocus", () => {
    const win = fake(), doc = fake(), focus = vi.fn();
    const ref = { current: { contains: () => false } as unknown as HTMLElement };
    const refocus = { current: { focus } as unknown as HTMLElement };
    const off = attachDismiss(() => {}, { ref, refocus }, win, doc);
    doc.fire("pointerdown", { target: {} });
    expect(focus).not.toHaveBeenCalled();
    off();
    expect(win.count("keydown") + doc.count("pointerdown") + doc.count("keydown")).toBe(0);
  });
});

describe("moved sites", () => {
  // a file the public copy leaves out is not there to check
  for (const f of ["app/bell.tsx", "app/nav-links.tsx", "app/leads/lead-table.tsx", "app/_ui/lead-panel/lead-panel.tsx", "app/files/files-view.tsx", "app/settings/treasure-hunt/treasure-view.tsx"].filter((x) => existsSync(x))) {
    it(`${f} uses useDismiss and has no Escape listener of its own`, () => {
      const s = readFileSync(f, "utf8");
      expect(s).toContain('from "@/app/_ui/use-dismiss"');
      expect(s).toMatch(/useDismiss\(/);
      expect(s).not.toMatch(/addEventListener\("keydown"/);
    });
  }
});
