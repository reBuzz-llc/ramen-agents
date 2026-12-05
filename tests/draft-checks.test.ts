// The Validator's quality note on a bot-written draft (OW32): a line on the pack card and in the lead's panel, never on a draft a
// person wrote or edited last; with the switch on it holds the row off that channel's lists with its own line; off, nothing
// is held. Invented leads.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SendPack from "@/app/send-pack";
import WhatsAppPack from "@/app/whatsapp-pack";
import { accept } from "@/lib/claims";
import { memoryDb, type Db } from "@/lib/db";
import { leads } from "@/lib/db/schema";
import { draftChecksOf, failedChecks, holdChecks } from "@/lib/draft-checks";
import { CHECK_WORDS, checksIn, heldLine } from "@/lib/draft-checks-words";
import { raiseFlag, resolveFlag } from "@/lib/flags";
import { HELD_LINE } from "@/lib/held-drafts";
import { writeLead, type Actor } from "@/lib/leads";
import { packRows } from "@/lib/pack-rows";
import { sendNext } from "@/lib/send-next";
import { fillPack, heldPack, packOf } from "@/lib/send-pack";
import { addUser, createTenant } from "@/lib/tenants";
import { heldSendList, sendList, VERIFIED } from "@/lib/whatsapp-pack";
import { saveBoardAsList } from "./helpers/saved-send-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
const BOT: Actor = { kind: "bot", name: "Outreach Writer", via: "engine" };
let db: Db;
let t = "";
let u = "";
let ANN: Extract<Actor, { kind: "person" }>;
const ids: string[] = [];
async function mk(i: number, extra: Record<string, unknown> = {}) {
  const r = await writeLead(db, t, {}, { business: `Shop 0${i}`, website: `https://shop${i}.example`, business_email: `hi@shop${i}.example`, whatsapp: `+1718555${String(100 + i).padStart(4, "0")}`, draft_email: "Hi.", draft_whatsapp: "Hi.", lead_score: 90 - i }, BOT, { create: true });
  if (!r.ok) throw new Error(r.message);
  if (Object.keys(extra).length) await db.update(leads).set(extra).where(eq(leads.id, String(r.lead.id)));
  ids.push(String(r.lead.id));
}
const note = (id: string, detail = "email: fails price, pain point") => raiseFlag(db, t, id, "OW32", detail, "validator");

beforeEach(async () => {
  process.env.PEEK_HOLD_CHECKS = ""; // off, unless a test turns it on
  ids.length = 0;
  db = await memoryDb();
  const c = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
  t = c.tenant.id;
  u = c.owner.id;
  ANN = { kind: "person", name: "Ann", userId: (await addUser(db, t, "ann@acme.example", "Ann")).id };
  for (let i = 0; i < 3; i++) await mk(i);
});
afterEach(() => {
  delete process.env.PEEK_HOLD_CHECKS;
});

describe("the note", () => {
  it("is read only in its fixed shape, for its channel, from the fixed words", () => {
    expect(checksIn("email: fails price, pain point", "email")).toEqual(["price", "pain point"]);
    expect(checksIn("email: fails price", "whatsapp")).toEqual([]);
    expect(checksIn("whatsapp: fails wording", "whatsapp")).toEqual(["wording"]);
    expect(checksIn("email: fails <b>Bella Pizza</b>, price", "email")).toEqual(["price"]);
    for (const d of ["", "price", "email fails price", "both: fails price"]) expect(checksIn(d, "email")).toEqual([]);
  });

  it("holds for every check by default, and the switch takes none, all, or a list of the words", () => {
    delete process.env.PEEK_HOLD_CHECKS;
    expect(holdChecks()).toEqual([...CHECK_WORDS]);
    process.env.PEEK_HOLD_CHECKS = "";
    expect(holdChecks()).toEqual([]);
    process.env.PEEK_HOLD_CHECKS = "greeting, invented figures, nonsense";
    expect(holdChecks()).toEqual(["greeting", "invented figures"]);
  });
});

describe("the line, with the switch off", () => {
  it("shows on the pack card and in the panel, holds nothing, and goes when a person edits the draft or the note closes", async () => {
    await accept(db, t, ids[0], u);
    await accept(db, t, ids[1], u);
    const f = await note(ids[0]);
    await note(ids[1]);
    const pack = await packOf(db, t, u);
    expect(pack.map((l) => [l.id, l.checks])).toEqual([[ids[0], ["price", "pain point"]], [ids[1], ["price", "pain point"]]]);
    expect(await draftChecksOf(db, t, ids[0])).toEqual({ draft_email: ["price", "pain point"] });
    const html = renderToStaticMarkup(createElement(SendPack, { pack, held: [], size: 10, me: "Olu", others: null, today: { sent: 0, goal: 5, left: 5 } }));
    expect(html).toContain("Check before sending: fails price, pain point");
    await writeLead(db, t, { id: ids[0] }, { draft_email: "Hi, mine." }, ANN);
    await resolveFlag(db, t, ids[1], (await note(ids[1]))!.id, "validator");
    expect((await packOf(db, t, u)).map((l) => l.checks)).toEqual([[], []]);
    expect(await draftChecksOf(db, t, ids[0])).toEqual({});
    expect((await failedChecks(db, t, ids, "whatsapp")).size).toBe(0);
    expect(f).not.toBeNull();
  });

  it("shows a WhatsApp note on the WhatsApp list only", async () => {
    await db.update(leads).set({ whatsappStatus: VERIFIED }).where(eq(leads.id, ids[0]));
    await note(ids[0], "whatsapp: fails wording");
    const list = await sendList(db, t, u);
    expect(list.find((l) => l.id === ids[0])!.checks).toEqual(["wording"]);
    const html = renderToStaticMarkup(createElement(WhatsAppPack, { checks: [], send: list, held: [], size: 20, today: { sent: 0, goal: 5, left: 5 } }));
    expect(html).toContain("Check before sending: fails wording");
  });
});

describe("the hold, with the switch on", () => {
  const lineFor = heldLine(["price", "pain point"]);

  it("takes the row off that channel's lists with its line, and a person's edit releases it at once", async () => {
    process.env.PEEK_HOLD_CHECKS = "all";
    await saveBoardAsList(db, t);
    await fillPack(db, t, u);
    await note(ids[0]);
    expect((await packOf(db, t, u)).map((l) => l.id)).toEqual([ids[1], ids[2]]);
    expect(await heldPack(db, t, u)).toEqual([{ id: ids[0], business: "Shop 00", reason: lineFor }]);
    expect(lineFor).toBe("Held: this draft fails a quality check (price, pain point). It waits for a rewrite; you can edit it yourself to release it.");
    expect((await sendNext(db, t)).held).toEqual([{ business: "Shop 00", reason: lineFor }]);
    const r = await packRows(db, t);
    expect(r.hold_checks).toEqual([...CHECK_WORDS]);
    expect(r.rows.map((x) => x.id)).not.toContain(ids[0]);
    expect(r.held).toEqual([{ id: ids[0], channel: "email", state: "in_pack" }]);
    expect(r.packs).toEqual([{ key: expect.stringMatching(/^[0-9a-f]{12}$/), channel: "email", sendable: 2, held: 1 }]);
    expect(JSON.stringify(r)).not.toContain(u);
    await writeLead(db, t, { id: ids[0] }, { draft_email: "Hi, mine." }, ANN); // the note is still open
    expect((await packOf(db, t, u)).map((l) => l.id)).toContain(ids[0]);
    expect((await packRows(db, t)).held).toEqual([]);
  });

  it("holds only for the words of the switch, and another hold's line is shown first", async () => {
    process.env.PEEK_HOLD_CHECKS = "greeting";
    await accept(db, t, ids[0], u);
    await accept(db, t, ids[1], u);
    await note(ids[0]);
    await note(ids[1], "email: fails greeting, price");
    expect((await packOf(db, t, u)).map((l) => l.id)).toEqual([ids[0]]);
    await raiseFlag(db, t, ids[1], "OW27", "x", "validator");
    expect((await heldPack(db, t, u)).map((l) => l.reason)).toEqual([HELD_LINE]);
  });

  it("holds the WhatsApp lists for a WhatsApp note, and the email ones stay", async () => {
    process.env.PEEK_HOLD_CHECKS = "all";
    await db.update(leads).set({ whatsappStatus: VERIFIED }).where(eq(leads.id, ids[0]));
    await note(ids[0], "whatsapp: fails wording, length");
    expect((await sendList(db, t, u)).map((l) => l.id)).not.toContain(ids[0]);
    expect((await heldSendList(db, t, u)).map((l) => l.reason)).toEqual([heldLine(["wording", "length"])]);
    await saveBoardAsList(db, t);
    expect((await sendNext(db, t)).rows.map((r) => r.id)).toContain(ids[0]);
  });

  it("off, the same notes hold nothing", async () => {
    await accept(db, t, ids[0], u);
    await note(ids[0]);
    expect((await packOf(db, t, u)).map((l) => l.id)).toEqual([ids[0]]);
    const r = await packRows(db, t);
    expect([r.hold_checks, r.held]).toEqual([[], []]);
    expect(r.packs[0]).toMatchObject({ sendable: 1, held: 0 });
  });
});
