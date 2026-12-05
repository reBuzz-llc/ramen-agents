import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { copyAndSay, copyText } from "../app/_ui/copy-text";

afterEach(() => vi.unstubAllGlobals());

describe("copyText", () => {
  it("writes the text and returns true", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await copyText("hello")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");
  });
  it("returns false when writeText rejects", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    expect(await copyText("x")).toBe(false);
  });
  it("returns false when there is no clipboard", async () => {
    vi.stubGlobal("navigator", {});
    expect(await copyText("x")).toBe(false);
  });
});

describe("copyAndSay", () => {
  it("says ok or fail", async () => {
    const say = vi.fn();
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    expect(await copyAndSay("a", say, "OK", "FAIL")).toBe(true);
    vi.stubGlobal("navigator", {});
    expect(await copyAndSay("a", say, "OK", "FAIL")).toBe(false);
    expect(say.mock.calls).toEqual([["OK"], ["FAIL"]]);
  });
});

describe("moved sites", () => {
  const sites = [
    "app/send-pack.tsx",
    "app/whatsapp-pack.tsx",
    "app/follow-ups.tsx",
    "app/settings/add-member.tsx",
    "app/settings/keys/keys-view.tsx",
    "app/settings/treasure-hunt/treasure-view.tsx",
    "app/leads/leads-view.tsx",
    "app/leads/follow-up-view.tsx",
    "app/leads/rich-cell.tsx",
  ];
  // a file the public copy leaves out is not there to check
  for (const f of sites.filter((x) => existsSync(x))) {
    it(`${f} uses the helper`, () => {
      const src = readFileSync(f, "utf8");
      expect(src).toContain("_ui/copy-text");
      expect(src).not.toContain("navigator.clipboard.writeText");
    });
  }
});
