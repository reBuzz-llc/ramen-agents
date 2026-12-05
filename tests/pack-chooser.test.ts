// The send pack's "what kind of pack" chooser: closed until the Fill button is pressed, and the plain helpers behind it.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const leads = [
  { group: "Food and drink", city: "Springfield, ST", pkg: "Starter", sample: true },
  { group: "Food and drink", city: "Rivertown, ST", pkg: "Plus", sample: false },
  { group: "Shops", city: "Springfield, ST", pkg: "Starter", sample: false },
];
const none = { group: "", city: "", pkg: "", sample: "" as const };

describe("pack chooser helpers", () => {
  it("counts the leads that fit a combination, empty meaning any", async () => {
    const { matchCount } = await import("@/app/send-pack");
    expect(matchCount(leads, none)).toBe(3);
    expect(matchCount(leads, { ...none, group: "Food and drink" })).toBe(2);
    expect(matchCount(leads, { ...none, city: "Springfield, ST", pkg: "Starter" })).toBe(2);
    expect(matchCount(leads, { ...none, city: "Springfield, ST", sample: "yes" })).toBe(1);
    expect(matchCount(leads, { ...none, sample: "no" })).toBe(2);
    expect(matchCount(leads, { ...none, group: "Shops", pkg: "Plus" })).toBe(0);
  });

  it("sends only the chosen keys", async () => {
    const { filterOf } = await import("@/app/send-pack");
    expect(filterOf(none)).toEqual({});
    expect(filterOf({ ...none, city: "Springfield, ST", sample: "no" })).toEqual({ city: "Springfield, ST", sample: "no" });
  });

  it("keeps a remembered choice only where its values still exist", async () => {
    const { rememberedChoice } = await import("@/app/send-pack");
    const ch = { groups: [["Shops", 1]] as [string, number][], cities: [["Springfield, ST", 2]] as [string, number][], pkgs: [] as [string, number][] };
    expect(rememberedChoice({ group: "Shops", city: "Gone, ST", pkg: "Starter", sample: "yes" }, ch)).toEqual({ group: "Shops", city: "", pkg: "", sample: "yes" });
    expect(rememberedChoice(null, ch)).toEqual(none);
    expect(rememberedChoice({ sample: "maybe", group: 4 }, ch)).toEqual(none);
  });
});

describe("pack chooser, closed", () => {
  it("shows the Fill button and no chooser until it is pressed", async () => {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));
    const { default: SendPack } = await import("@/app/send-pack");
    vi.doUnmock("next/navigation");
    const today = { sent: 0, goal: 5, left: 5 };
    const html = renderToStaticMarkup(createElement(SendPack, { pack: [], size: 10, me: "Olu", others: null, today }));
    expect(html).toContain("Fill my pack (10)");
    expect(html).not.toContain("data-pack-chooser");
    expect(html).not.toContain("Loading the choices");
  });
});
