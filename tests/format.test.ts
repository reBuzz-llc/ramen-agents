import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fileSize, formatDay, formatDayTime, formatTime, formatWhen, formatWhenIn } from "@/lib/format";

const AT = "2026-03-04T09:05:00Z";

describe("fileSize", () => {
  it("shows whole KB with a 1 KB minimum below 1 MB and one-decimal MB from there", () => {
    expect(fileSize(0)).toBe("1 KB");
    expect(fileSize(1)).toBe("1 KB");
    expect(fileSize(1536)).toBe("2 KB");
    expect(fileSize(1048575)).toBe("1024 KB");
    expect(fileSize(1048576)).toBe("1.0 MB");
    expect(fileSize(1572864)).toBe("1.5 MB");
  });
});

describe("date and time formatters", () => {
  it("formatDay prints year, short month and day", () => {
    expect(formatDay("2026-03-04T12:00:00Z")).toMatch(/2026/);
    expect(formatDay("2026-03-04T12:00:00Z")).toMatch(/Mar|3/);
  });
  it("formatWhen, formatDayTime and formatTime print a clock time", () => {
    expect(formatWhen(AT)).toMatch(/\d{1,2}:\d{2}/);
    expect(formatDayTime(AT)).toMatch(/\d{1,2}:\d{2}/);
    expect(formatTime(AT)).toMatch(/^\d{2}:\d{2}/);
    expect(formatTime(new Date(AT))).toBe(formatTime(AT));
  });
  it("formatWhenIn uses en-US and the given time zone", () => {
    expect(formatWhenIn(AT, "UTC")).toBe("Mar 4, 9:05 AM");
    expect(formatWhenIn(AT, "Asia/Tokyo")).toBe("Mar 4, 6:05 PM");
    expect(formatWhenIn(new Date(AT), "Asia/Tokyo")).toBe("Mar 4, 6:05 PM");
  });
  it("formatWhenIn falls back to the runtime clock for no zone or an unknown one", () => {
    expect(formatWhenIn(AT, "Not/AZone")).toBe(formatWhenIn(AT));
    expect(formatWhenIn(AT, "")).toBe(formatWhenIn(AT));
  });
});

describe("the pages use lib/format and keep no copy", () => {
  const moved: Record<string, RegExp[]> = {
    "app/files/files-view.tsx": [/const size = /],
    "app/asset/asset-view.tsx": [/const size = /],
    "app/settings/treasure-hunt/treasure-view.tsx": [/const size = /, /const day = /],
    "app/settings/keys/keys-view.tsx": [/const mb = /, /toLocaleString\(/],
    "app/approvals/approvals-view.tsx": [/const when = /, /toLocaleString\(/],
    "app/email-review/page.tsx": [/Intl\.DateTimeFormat/],
    "app/settings/notice/page.tsx": [/const when = /, /toLocaleString\(/],
    "app/projects/[id]/page.tsx": [/const time = /, /toLocaleTimeString/],
    "app/clock/clock-view.tsx": [/const time = /, /toLocaleString\(/, /toLocaleTimeString/],
    "app/asset/list-tools.tsx": [/export const day = /, /toLocaleDateString/],
    "app/packages/packages-view.tsx": [/\bday\(/],
    "app/bell.tsx": [/toLocaleString\(/],
    "app/samples/sample-cards.tsx": [/toLocaleString\(/],
  };
  // a file the public copy leaves out is not there to check
  for (const [file, copies] of Object.entries(moved).filter(([f]) => existsSync(f))) {
    it(file, () => {
      const src = readFileSync(file, "utf8");
      expect(src).toMatch(/from "@\/lib\/format"/);
      for (const re of copies) expect(src).not.toMatch(re);
    });
  }
});
