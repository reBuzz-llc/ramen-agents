// The Leaderboard and This week as one page: an old /leaderboard address opens it at the same period with that person's
// points open; a member sees everyone's points but their own columns only on their own row. Invented people.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDb, type Db } from "@/lib/db";
import { leaderboardHref } from "@/lib/leaderboard-link";
import { shifts } from "@/lib/db/schema";
import type { Me } from "@/lib/principal";
import { accept } from "@/lib/claims";
import { writeLead } from "@/lib/leads";
import { addUser, createTenant } from "@/lib/tenants";

let db: Db;
let who: Me;
let owner: Me;
let ann: Me;
let bo: Me;
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => db }));
vi.mock("@/lib/page-me", () => ({ pageMe: async () => who }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/week", redirect: (to: string) => { throw new Error(`to ${to}`); } }));

beforeEach(async () => {
  db = await memoryDb();
  const c = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
  const me = (u: { id: string; name: string | null; email: string }, role: Me["role"]): Me => ({ userId: u.id, tenantId: c.tenant.id, tenantName: "Acme", email: u.email, name: u.name ?? "", role, settings: { timezone: "UTC" } as Me["settings"], acked: true, firstSignedInAt: null });
  owner = me(c.owner, "owner");
  ann = me(await addUser(db, c.tenant.id, "ann@acme.example", "Ann"), "member");
  bo = me(await addUser(db, c.tenant.id, "bo@acme.example", "Bo"), "member");
  for (const [m, n, hours] of [[ann, 2, 1], [bo, 3, 7]] as const) {
    for (let i = 0; i < n; i++) {
      const actor = { kind: "person" as const, name: m.name, userId: m.userId };
      const r = await writeLead(db, c.tenant.id, {}, { business: `${m.name} Shop ${i}`, website: `https://${m.name}${i}.example` }, actor, { create: true });
      if (!r.ok) throw new Error(r.message);
      if (i === 0) await accept(db, c.tenant.id, String(r.lead.id), m.userId);
      else await writeLead(db, c.tenant.id, { id: String(r.lead.id) }, { email_status: "Email Sent", result: "Emailed" }, actor);
    }
    const start = new Date(Date.now() - 8 * 3_600_000 + 60_000 * 5);
    await db.insert(shifts).values({ tenantId: c.tenant.id, userId: m.userId, startedAt: start, endedAt: new Date(start.getTime() + hours * 3_600_000) });
  }
});
const page = async (as: Me, sp: Record<string, string> = {}) => {
  who = as;
  const { default: Page } = await import("@/app/week/page");
  return renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ p: "month", ...sp }) }));
};
const rowOf = (html: string, name: string) => html.split("<tr").find((r) => r.includes("data-points-open") && r.includes(`>${name} <`)) ?? "";

describe("the old address", () => {
  it("opens the same period, and that person's points", () => {
    expect(leaderboardHref({ p: "month", who: "x" })).toBe("/week?p=month&points=x");
    expect(leaderboardHref({ p: "range", from: "2026-11-01", to: "2026-11-05" })).toBe("/week?p=range&from=2026-11-01&to=2026-11-05");
    expect(leaderboardHref({})).toBe("/week");
  });
  it("redirects there", async () => {
    const { default: Old } = await import("@/app/leaderboard/page");
    await expect(Old({ searchParams: Promise.resolve({ p: "month" }) })).rejects.toThrow("to /week?p=month");
  });
});

describe("the one page", () => {
  it("is called Leaderboard, with everyone's points, the top three, how points work, and for an owner everyone's own columns", async () => {
    const html = await page(owner);
    expect(html).toContain(">Leaderboard</h1>");
    expect(html).toContain("data-top-three");
    expect(html).toContain("How points work");
    for (const n of ["Ann", "Bo"]) {
      expect(rowOf(html, n)).not.toBe("");
      expect(rowOf(html, n)).toContain("data-emails");
    }
    expect(rowOf(html, "Bo")).toContain("7h 00m");
    expect(rowOf(html.split("data-off-board")[0], "Olu")).toBe(""); // an owner is on no board
    // no Sent column (the goal columns carry the sends); each goal number opens that person's sends of its channel, this period
    expect(html).not.toContain(">Sent</th>");
    expect(rowOf(html, "Bo")).toContain(`href="/week/taken/${bo.userId}?show=sent&amp;channel=Email&amp;p=month"`);
    expect(rowOf(html, "Bo")).toContain(`href="/week/taken/${bo.userId}?show=sent&amp;channel=WhatsApp&amp;p=month"`);
  });

  it("a member sees their own columns on their own row and only the points columns of the others", async () => {
    const html = await page(ann);
    expect(rowOf(html, "Ann")).toContain("1h 00m");
    const bos = rowOf(html, "Bo");
    expect(bos).not.toBe("");
    for (const secret of ["7h 00m", "/week/taken/", "Statement", "/week/statement/"]) expect(bos).not.toContain(secret);
    expect(html).not.toContain(`/week/taken/${bo.userId}`);
    expect(html).not.toContain(`/week/statement/${bo.userId}`);
    expect(html).not.toContain("Team now");
    // nor can they open another's list of what they did
    expect(await page(ann, { who: bo.userId })).not.toContain("Bo Shop");
  });

  it("opens a person's points below their row for anyone, and their list of what they did where allowed", async () => {
    const points = await page(ann, { points: bo.userId });
    expect(points).toContain("How Bo&#x27;s points add up");
    expect(await page(ann)).not.toContain("points add up\"");
  });
});
