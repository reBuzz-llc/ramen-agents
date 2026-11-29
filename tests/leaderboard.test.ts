import { describe, expect, it } from "vitest";
import { DEFAULT_WEIGHTS, standings, weightsOf } from "@/lib/leaderboard";
import type { PersonWeek } from "@/lib/scoreboard";

const p = (name: string, o: Partial<PersonWeek> = {}): PersonWeek => ({ userId: name, name, role: "member", sent: 0, replies: 0, meetings: 0, clients: 0, minutes: 0, ...o });

describe("the leaderboard", () => {
  it("ranks by points, results weighing most, never hours; the owner is left off", () => {
    const s = standings([p("Ann", { sent: 60 }), p("Bo", { replies: 1, minutes: 5000 }), p("Cy", { clients: 1 }), p("Olu", { role: "owner", clients: 9 })], DEFAULT_WEIGHTS);
    expect(s.map((r) => [r.name, r.points, r.rank])).toEqual([
      ["Cy", 60, 1], // equal points share a rank; the one with a client lists first
      ["Ann", 60, 1],
      ["Bo", 18, 3], // 5,000 minutes on the clock earn nothing
    ]);
  });
  it("uses the owner's weights where set, the defaults elsewhere; nothing unknown or negative", () => {
    expect(weightsOf({ sent: 2 })).toEqual({ ...DEFAULT_WEIGHTS, sent: 2 });
    expect(weightsOf({ replies: -4, nope: 9 } as never)).toEqual(DEFAULT_WEIGHTS);
  });
  it("adds follow-ups, fixed drafts, goal days and Did, and takes a bounce off; each part shown", async () => {
    const { pointsLines, pointsOf } = await import("@/lib/leaderboard");
    const r = p("Ann", { sent: 4, whatsapp: 3, replies: 1, meetings: 1, bounced: 2 });
    const x = { followUps: 2, fixed: 3, goalDays: { email: 2, whatsapp: 1 }, did: 45 };
    // 7 sends + 2 follow-ups + 3 fixed + 3 goal days × 2 + 18 + 30 - 2 bounces + 22 (45 things, 1 per 2)
    expect(pointsOf(r, DEFAULT_WEIGHTS, x)).toBe(7 + 2 + 3 + 6 + 18 + 30 - 2 + 22);
    expect(pointsLines(r, DEFAULT_WEIGHTS, x).find((l) => l.key === "did")).toMatchObject({ count: 45, each: "1 per 2", points: 22 });
    expect(pointsOf(r, { ...DEFAULT_WEIGHTS, didPer: 0 }, x)).toBe(7 + 2 + 3 + 6 + 18 + 30 - 2);
    expect(standings([r], DEFAULT_WEIGHTS, new Map([["Ann", x]]))[0]).toMatchObject({ points: 86, extra: x });
  });
});

describe("WhatsApp sends on the board", () => {
  it("earn what an email does, and read as emails · WhatsApp", async () => {
    const { pointsOf, sendsLabel } = await import("@/lib/leaderboard");
    expect(pointsOf(p("Ann", { sent: 2, whatsapp: 3 }), DEFAULT_WEIGHTS)).toBe(5 * DEFAULT_WEIGHTS.sent);
    expect(pointsOf(p("Bo", { sent: 2 }), DEFAULT_WEIGHTS)).toBe(2 * DEFAULT_WEIGHTS.sent); // a week saved before: no whatsapp
    expect(sendsLabel({ sent: 12, whatsapp: 4 })).toBe("12 emails · 4 WhatsApp");
    expect(sendsLabel({ sent: 12, whatsapp: 0 })).toBe("12");
  });
});
