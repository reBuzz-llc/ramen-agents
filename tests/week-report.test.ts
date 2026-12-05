// This week's report as a PDF: the figures are the page's own counts for the dates, split day by day; a member's holds
// their own row only; the file is a whole PDF. Invented people and leads.
import { eq } from "drizzle-orm";
import { writeFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDb, type Db } from "@/lib/db";
import { leadFollowUps, leads, shifts } from "@/lib/db/schema";
import { writeLead } from "@/lib/leads";
import { pdfOf, wrap } from "@/lib/pdf-text";
import type { Me } from "@/lib/principal";
import { addUser, createTenant } from "@/lib/tenants";
import { weekReport, weekReportPdf } from "@/lib/week-report";

let db: Db;
let ann: Me;
let bo: Me;
let owner: Me;
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => db }));
let signedIn: Me;
vi.mock("@/lib/guard", () => ({ guard: async () => ({ who: signedIn }) }));

const at = (s: string) => new Date(s);
const NOW = at("2026-11-20T12:00:00Z");
const RANGE = { p: "range", from: "2026-11-16", to: "2026-11-18" };
const text = (b: Uint8Array) => Buffer.from(b).toString("latin1");

async function sent(name: string, by: string, when: string) {
  const r = await writeLead(db, owner.tenantId, {}, { business: name, website: `https://${name.replace(/\W+/g, "").toLowerCase()}.example` }, { kind: "bot", name: "Lead Gen", via: "engine" }, { create: true });
  if (!r.ok) throw new Error(r.message);
  await db.update(leads).set({ emailStatus: "Email Sent", sentBy: [by], sentAt: at(when), updatedAt: at(when) }).where(eq(leads.id, String(r.lead.id)));
  return String(r.lead.id);
}

beforeEach(async () => {
  db = await memoryDb();
  const c = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
  const me = (u: { id: string; name: string | null; email: string }, role: Me["role"]): Me => ({ userId: u.id, tenantId: c.tenant.id, tenantName: "Acme", email: u.email, name: u.name ?? "", role, settings: { timezone: "UTC" } as Me["settings"], acked: true, firstSignedInAt: null });
  owner = me(c.owner, "owner");
  ann = me(await addUser(db, c.tenant.id, "ann@acme.example", "Ann"), "member");
  bo = me(await addUser(db, c.tenant.id, "bo@acme.example", "Bo (Jr) Ünal"), "member");
  const first = await sent("Shop A", "Ann", "2026-11-16T09:00:00Z");
  await sent("Shop B", "Ann", "2026-11-17T09:00:00Z");
  await sent("Shop C", "Bo (Jr) Ünal", "2026-11-18T23:59:00Z");
  await sent("Shop late", "Ann", "2026-11-19T00:00:00Z"); // the day after the range
  await db.insert(leadFollowUps).values([
    { tenantId: owner.tenantId, leadId: first, step: 1, channel: "email", sentAt: at("2026-11-18T10:00:00Z"), byUser: ann.userId, byName: "Ann" },
    { tenantId: owner.tenantId, leadId: first, step: 2, channel: "whatsapp", sentAt: at("2026-11-19T10:00:00Z"), byUser: ann.userId, byName: "Ann" },
  ]);
  await db.insert(shifts).values({ tenantId: owner.tenantId, userId: ann.userId, startedAt: at("2026-11-17T08:00:00Z"), endedAt: at("2026-11-17T09:30:00Z") });
});

describe("the period's report", () => {
  it("counts the dates picked, in total and day by day, the follow-ups included; the owner is in no row", async () => {
    const r = await weekReport(db, owner, RANGE, NOW);
    expect(r.rows.map((x) => [x.name, x.emails, x.whatsapp, x.minutes]).sort()).toEqual([["Ann", 3, 0, 90], ["Bo (Jr) Ünal", 1, 0, 0]]);
    expect(r.total).toMatchObject({ emails: 4, whatsapp: 0, minutes: 90 });
    expect(r.followUps).toBe(1);
    expect(r.days.map((d) => [d.day, d.total.emails, d.total.minutes])).toEqual([["2026-11-16", 1, 0], ["2026-11-17", 1, 90], ["2026-11-18", 2, 0]]);
    for (const k of ["emails", "whatsapp", "replies", "meetings", "clients", "minutes"] as const) expect(r.days.reduce((t, d) => t + d.total[k], 0)).toBe(r.total[k]);
  });

  it("gives a member their own row only", async () => {
    const r = await weekReport(db, bo, RANGE, NOW);
    expect(r.rows.map((x) => x.userId)).toEqual([bo.userId]);
    expect(r.total.emails).toBe(1);
    expect(r.followUps).toBe(0);
    expect(r.days.every((d) => d.rows.every((x) => x.userId === bo.userId))).toBe(true);
    expect(text(weekReportPdf(r, "Acme", "now"))).not.toContain("Ann");
  });

  it("stops at today when the dates run on, and has no day for dates to come", async () => {
    expect((await weekReport(db, owner, { p: "range", from: "2026-11-19", to: "2026-11-25" }, NOW)).days.map((d) => d.day)).toEqual(["2026-11-19", "2026-11-20"]);
    expect((await weekReport(db, owner, { p: "range", from: "2026-11-23", to: "2026-11-25" }, NOW)).days).toEqual([]);
  });

  it("downloads as a PDF named by its dates, and dates that make no range go back to the page", async () => {
    const { GET } = await import("@/app/week/report/route");
    signedIn = owner;
    const ok = await GET(new Request("http://x/week/report?p=range&from=2026-11-16&to=2026-11-18"));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/pdf");
    expect(ok.headers.get("content-disposition")).toBe('attachment; filename="peek-report-2026-11-16-to-2026-11-18.pdf"');
    const pdf = text(new Uint8Array(await ok.arrayBuffer()));
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf).toContain("Tue 2026-11-17");
    if (process.env.REPORT_OUT) writeFileSync(process.env.REPORT_OUT, Buffer.from(pdf, "latin1"));
    const bad = await GET(new Request("http://x/week/report?p=range&from=2026-11-18&to=2026-11-16"));
    expect([bad.status, bad.headers.get("location")]).toEqual([303, "/week?p=range&from=2026-11-18&to=2026-11-16"]);
  });
});

describe("the PDF writer", () => {
  it("writes a whole file: every object where its table says, pages added as needed, special characters escaped", () => {
    const pdf = text(pdfOf("T", [{ text: "a (b) \\ é – 你" }, ...Array.from({ length: 120 }, (_, i) => ({ text: `line ${i}` }))]));
    expect(pdf).toContain("(a \\(b\\) \\\\ \xe9 \x96 ?) Tj");
    expect(pdf).toMatch(/\/Count 3 /);
    const xref = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    const rows = pdf.slice(xref).split("\n").slice(3).filter((l) => / 00000 n/.test(l));
    rows.forEach((l, i) => expect(pdf.slice(Number(l.slice(0, 10))).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });

  it("breaks long lines at spaces", () => {
    const w = wrap("word ".repeat(80), 10);
    expect(w.length).toBeGreaterThan(1);
    expect(w.join(" ")).toBe("word ".repeat(80).trim());
  });
});
