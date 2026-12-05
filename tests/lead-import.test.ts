import { describe, expect, it } from "vitest";
import { memoryDb } from "@/lib/db";
import { autoMap, importReportCsv, mapRows, parseCsv, planImport, runImport } from "@/lib/lead-import";
import { getLead, historyOf, listLeads, writeLead } from "@/lib/leads";
import { createTenant } from "@/lib/tenants";

const CSV = `﻿Business Name,Website,E-mail,WhatsApp,Phone,Borough,Category,Owner,Title,Notes,Ignored
Acme Bakery,acmebakery.example,hello@acmebakery.example,https://wa.me/17185550100,(718) 555-0100,Queens,Bakery,Maria Lopez,Owner,"Met at the fair, ""great"" bread",x
"Bravo Barbers, LLC",https://www.bravo.example/,,,,Brooklyn,Barbershop,,,,
Cedar Dental,,cedar@gmail.example,,,Manhattan,Dental clinic,,,,
Acme Bakery Two,http://acmebakery.example/menu,,,,Queens,Bakery,,,,
cedar dental,,,,,manhattan,,,,,
,,,,,Queens,Florist,,,,
Delta Yoga,,,,,Brooklyn,Yoga,,,,
`;

describe("reading the file", () => {
  it("parses quotes, doubled quotes, commas inside quotes, a BOM and semicolons; maps headers by name", () => {
    const t = parseCsv(CSV);
    expect(t[0][0]).toBe("Business Name");
    expect(t[1][9]).toBe('Met at the fair, "great" bread');
    expect(t[2][0]).toBe("Bravo Barbers, LLC");
    expect(parseCsv("name;city\nA;Queens\r\n\r\nB;Bronx")).toEqual([["name", "city"], ["A", "Queens"], ["B", "Bronx"]]);
    expect(autoMap(t[0])).toEqual(["business", "website", "business_email", "whatsapp", "phone", "city", "industry", "contact_person", "contact_role", "notes", null]);
    expect(autoMap(["Name", "Company", "url"])).toEqual(["business", null, "website"]); // a field is taken once
  });
});

async function board() {
  const db = await memoryDb();
  const { tenant, owner } = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu Ade" });
  await writeLead(db, tenant.id, {}, { business: "Delta Yoga Studio", website: "https://deltayoga.example", location: "Astoria, NY, USA" }, { kind: "bot", name: "Lead Gen", via: "engine" }, { create: true });
  await writeLead(db, tenant.id, {}, { business: "Delta Yoga", location: "Brooklyn, NY, USA" }, { kind: "bot", name: "Lead Gen", via: "engine" }, { create: true });
  return { db, tenantId: tenant.id, who: { userId: owner.id, name: "Olu Ade" } };
}

describe("the dry run and the import", () => {
  const all = (rows: ReturnType<typeof mapRows>) => rows.map((r, i) => ({ ...r, row: i + 2 }));
  it("skips duplicates by website domain and by name plus city (on the board and in the file), rejects rows with no name", async () => {
    const { db, tenantId } = await board();
    const t = parseCsv(CSV);
    const rows = mapRows(t.slice(1), autoMap(t[0]));
    const plan = await planImport(db, tenantId, rows);
    expect(plan.map((l) => [l.row, l.outcome, l.batch])).toEqual([
      [2, "create", "email"],
      [3, "create", "listing"],
      [4, "create", "email"],
      [5, "skipped", undefined], // same website as row 2
      [6, "skipped", undefined], // same name and city as row 4
      [7, "rejected", undefined], // no business name
      [8, "skipped", undefined], // Delta Yoga in Brooklyn is on the board
    ]);
    expect(plan[3].reason).toBe("same website as row 2 of this file");
    expect(plan[4].reason).toBe("same name and city as row 4 of this file");
    expect(plan[6].reason).toBe("already on the board (same name and city): Delta Yoga");
    expect(plan[5].reason).toBe("no business name");
  });

  it("creates the new rows as the person, every cell in history, found by an import; the report is kept", async () => {
    const { db, tenantId, who } = await board();
    const t = parseCsv(CSV);
    const r = await runImport(db, tenantId, who, all(mapRows(t.slice(1), autoMap(t[0]))), "mined.csv", { now: new Date("2026-11-02T18:00:00Z") });
    expect([r.created, r.skipped, r.rejected]).toEqual([3, 3, 1]);
    const acme = (await listLeads(db, tenantId)).leads.find((l) => l.business === "Acme Bakery")!;
    expect(acme).toMatchObject({ website: "https://acmebakery.example", business_email: "hello@acmebakery.example", whatsapp: "https://wa.me/17185550100", phone: "+17185550100", city: "Queens", industry: "Bakery", contact_person: "Maria Lopez", contact_role: "Owner", found_by: "import: owner file 2026-11-02", email_status: null });
    const h = await historyOf(db, tenantId, acme.id);
    expect(h.every((x) => x.actor.kind === "person" && x.actor.name === "Olu Ade" && x.outcome === "applied")).toBe(true);
    expect(h.map((x) => x.column).sort()).toEqual(["business", "business_email", "contact_person", "contact_role", "evidence", "found_by", "industry", "location", "notes", "phone", "website", "whatsapp"]);
    // a bot cannot overwrite what the person imported (person wins), but fills what is empty
    const bot = await writeLead(db, tenantId, { id: acme.id }, { industry: "Cafe", pain_point: "Pain point: a PDF menu" }, { kind: "bot", name: "Lead Enricher", via: "engine" });
    expect(bot.ok && [bot.written, bot.refused.map((x) => x.reason)]).toEqual([["pain_point"], ["person_wins"]]);
    const report = await importReportCsv(db, tenantId, r.id);
    expect(report!.name).toMatch(/^lead-import-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(report!.csv.split("\n")[0]).toBe("row,business,outcome,reason");
    expect(report!.csv).toContain('7,"",rejected,"no business name"');
    expect(report!.csv).toContain('2,"Acme Bakery",created,"created"');
    // a second import of the same file creates nothing
    const again = await runImport(db, tenantId, who, all(mapRows(t.slice(1), autoMap(t[0]))), "mined.csv");
    expect(again.created).toBe(0);
    expect(await getLead(db, tenantId, { id: acme.id })).toMatchObject({ business: "Acme Bakery" });
  });
});

describe("a Google Maps business export (the owner's file's header)", () => {
  it("maps out of the box: emails and categories as fallbacks, location from city and state, the address, the map link, the listing", async () => {
    const { readFileSync } = await import("node:fs");
    const { leadFields, isMapsExport, MAPS_RULES, foundByOf } = await import("@/lib/lead-import");
    const t = parseCsv(readFileSync(new URL("./fixtures/maps-export.csv", import.meta.url), "utf8"));
    const m = autoMap(t[0]);
    const at = (h: string) => m[t[0].indexOf(h)];
    expect([at("name"), at("category"), at("phone"), at("email"), at("emails"), at("website"), at("address"), at("city"), at("state"), at("location_link"), at("rating"), at("review_count"), at("price_range"), at("place_id"), at("categories"), at("description"), at("status")]).toEqual([
      "business", "industry", "phone", "business_email", "emails", "website", "address", "city", "state", "map_link", "rating", "reviews", "price_range", "place_id", "categories", "notes", "status",
    ]);
    expect([at("latitude"), at("cid"), at("thumbnail"), at("open_hours")]).toEqual([null, null, null, null]);
    expect(isMapsExport(m)).toBe(true);
    const rows = mapRows(t.slice(1), m);
    expect(rows[1]).toMatchObject({ business: "Brooklyn Threads", business_email: "hello@brooklynthreads.example", industry: "Clothing store" }); // from emails and categories
    expect(rows[2].business_email).toBeUndefined(); // "[]": no email, still a lead
    const foundBy = foundByOf(true, new Date("2026-11-02T18:00:00Z"));
    expect(foundBy).toBe("import: google maps 2026-11-02");
    expect(leadFields(rows[0], { foundBy, maps: true, packageForWebsite: "SMB Website Care Retainer" })).toMatchObject({
      business: "Skirt Story - Staten Island",
      website: "http://www.skirtstory.example/",
      location: "Staten Island, NY, USA",
      address: "1171, 240 Page Ave #103, Staten Island, NY 10307, United States",
      industry: "Women's clothing store",
      map_link: "https://www.google.com/maps/place/Skirt+Story/data=!4m7!3m6!1s0x0:0x1",
      evidence: "http://www.skirtstory.example/",
      package: "SMB Website Care Retainer",
      listing: { rating: 4.3, reviews: 14, place_id: "ChIJexample0001" },
      notes: "Casual, California-inspired clothing.",
      found_by: "import: google maps 2026-11-02",
    });
    // no website: evidence is the map link, no package; the listing-only note
    expect(leadFields(rows[2], { foundBy, maps: true, packageForWebsite: "SMB Website Care Retainer", listingOnly: true })).toMatchObject({ website: null, evidence: "https://www.google.com/maps/place/Bronx+Kids+Wear/data=!4m7", package: null, notes: expect.stringMatching(/^No email, listing only\./) });
    // an Instagram page is not a website: it goes to Source pages
    expect(leadFields(rows[10], { foundBy })).toMatchObject({ website: null, source_pages: "https://www.instagram.com/instathrift\nhttps://www.google.com/maps/place/Insta+Thrift" });

    const { db, tenantId, who } = await board();
    const plan = await planImport(db, tenantId, rows, MAPS_RULES);
    expect(plan.map((l) => [l.business, l.outcome, l.batch ?? l.reason])).toEqual([
      ["Skirt Story - Staten Island", "create", "email"],
      ["Brooklyn Threads", "create", "email"],
      ["Bronx Kids Wear", "create", "listing"],
      ["Hoboken Linen", "create", "email"], // New Jersey is kept
      ["Philly Denim", "excluded", "outside NY and NJ"],
      ["Gone Boutique", "excluded", "closed"],
      ["Rainbow Shops - Bronx", "excluded", "a chain (3 or more branches in the file)"],
      ["Rainbow Shops - Queens", "excluded", "a chain (3 or more branches in the file)"],
      ["Rainbow Shops - Harlem", "excluded", "a chain (3 or more branches in the file)"],
      ["Quiet Tailor", "excluded", "neither an email nor a phone"],
      ["Insta Thrift", "create", "listing"],
    ]);
    expect(plan[10].social).toBe(true);
    // no rules: everything with a name is created, but for the second Rainbow branch (the same website as the first)
    expect((await planImport(db, tenantId, rows)).filter((l) => l.outcome === "create")).toHaveLength(10);

    // two batches, one report; the borough is read from the location
    const pick = (b: string) => plan.filter((l) => l.batch === b).map((l) => ({ ...rows[l.row - 2], row: l.row }));
    const notCreated = plan.filter((l) => l.outcome !== "create");
    const opts = { now: new Date("2026-11-02T18:00:00Z"), maps: true, packageForWebsite: "SMB Website Care Retainer" };
    const a = await runImport(db, tenantId, who, pick("email"), "maps.csv", { ...opts, batch: "email", excluded: notCreated });
    const b = await runImport(db, tenantId, who, pick("listing"), "maps.csv", { ...opts, batch: "listing", importId: a.id });
    expect(b.id).toBe(a.id);
    expect([a.created, b.created]).toEqual([3, 2]);
    const lead = (await listLeads(db, tenantId, { city: "Staten Island" })).leads[0];
    expect(lead).toMatchObject({ city: "Staten Island", state: "NY", phone: "+17185550178", found_by: "import: google maps 2026-11-02", package: "SMB Website Care Retainer", listing: { rating: 4.3, reviews: 14, place_id: "ChIJexample0001" } });
    const nj = (await listLeads(db, tenantId)).leads.find((l) => l.business === "Hoboken Linen")!;
    expect(nj).toMatchObject({ state: "NJ", location: "Hoboken, NJ, USA" });
    const kids = (await listLeads(db, tenantId)).leads.find((l) => l.business === "Bronx Kids Wear")!;
    expect(kids.notes).toMatch(/^No email, listing only\./);
    const report = await importReportCsv(db, tenantId, a.id);
    expect(report!.csv).toContain('4,"Bronx Kids Wear",created,"created (no email, listing only)"');
    expect(report!.csv).toContain('6,"Philly Denim",excluded,"outside NY and NJ"');
  });
});

describe("a website from the email's domain", () => {
  it("takes a business's own domain, never a free or shared mailbox", async () => {
    const { websiteFromEmail } = await import("@/lib/lead-import");
    expect(websiteFromEmail("hello@luna-salon.example")).toBe("https://luna-salon.example");
    expect(websiteFromEmail(" Info@WWW.Bodega.EXAMPLE ")).toBe("https://bodega.example");
    for (const free of ["a@gmail.com", "a@googlemail.com", "a@yahoo.com", "a@yahoo.co.uk", "a@yahoo.com.mx", "a@outlook.com", "a@outlook.fr", "a@hotmail.com", "a@hotmail.co.uk", "a@live.com", "a@icloud.com", "a@me.com", "a@proton.me", "a@protonmail.com", "a@aol.com", "a@verizon.net", "a@optonline.net", "a@cuny.edu", "a@nyc.gov", "a@school.edu.au"]) expect(websiteFromEmail(free), free).toBe("");
    for (const bad of ["", null, undefined, "no-at-sign", "two@@x.com", "a@localhost"]) expect(websiteFromEmail(bad)).toBe("");
  });

  it("fills an empty website on import, marked in History; a file's own website stays", async () => {
    const { db, tenantId, who } = await board();
    const csv = `Business Name,Website,E-mail,Borough\nLuna Salon,,hello@luna-salon.example,Queens\nPark Deli,,parkdeli@gmail.com,Bronx\nRio Grill,riogrill.example,owner@rio-group.example,Bronx\n`;
    const t = parseCsv(csv);
    const r = await runImport(db, tenantId, who, mapRows(t.slice(1), autoMap(t[0])).map((x, i) => ({ ...x, row: i + 2 })), "maps.csv");
    expect(r.created).toBe(3);
    const by = Object.fromEntries((await listLeads(db, tenantId)).leads.map((l) => [l.business, l]));
    expect(by["Luna Salon"].website).toBe("https://luna-salon.example");
    expect(by["Park Deli"].website).toBeNull();
    expect(by["Rio Grill"].website).toBe("https://riogrill.example");
    const h = await historyOf(db, tenantId, by["Luna Salon"].id);
    const site = h.find((x) => x.column === "website")!;
    expect(site).toMatchObject({ outcome: "applied", actor: { kind: "bot", via: "website from the email's domain, import" } });
    // a guess, not the person's: the Enricher may correct it
    const bot = await writeLead(db, tenantId, { id: by["Luna Salon"].id }, { website: "https://lunasalon.example" }, { kind: "bot", name: "Lead Enricher", via: "engine" });
    expect(bot.ok && bot.written).toEqual(["website"]);
  });
});

describe("a batch that runs out of time (a long batch was once cut off at 60 s with no report)", () => {
  it("stops after the deadline with the rows it handled and their report; the next request finishes; a re-run skips them all", async () => {
    const db = await memoryDb();
    const { tenant, owner } = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    const who = { userId: owner.id, name: "Olu" };
    const rows = ["Alpha Deli", "Beta Barbers", "Gamma Nails", "Delta Yoga", "Epsilon Cafe"].map((business, i) => ({ business, city: "Brooklyn", state: "NY", phone: `(718) 555-010${i}`, row: i + 2 }));
    let t = 0;
    const clock = () => (t += 10); // the clock is read before each row after the first: 10, 20 pass, 30 is past the deadline
    const first = await runImport(db, tenant.id, who, rows, "maps.csv", { batch: "listing", deadline: 25, clock });
    expect(first).toMatchObject({ done: 3, created: 3 });
    const rest = await runImport(db, tenant.id, who, rows.slice(first.done), "maps.csv", { batch: "listing", importId: first.id });
    expect(rest).toMatchObject({ id: first.id, done: 2, created: 2 });
    // the import's report holds all five
    expect((await importReportCsv(db, tenant.id, first.id))!.csv.trim().split("\n")).toHaveLength(6);
    // the same file again: every row already on the board, none written twice
    const plan = await planImport(db, tenant.id, rows, { states: null, skipClosed: false, skipChains: false, needContact: false });
    expect(plan.map((l) => l.outcome)).toEqual(["skipped", "skipped", "skipped", "skipped", "skipped"]);
    const again = await runImport(db, tenant.id, who, rows, "maps.csv", { batch: "listing" });
    expect(again).toMatchObject({ created: 0, skipped: 5 });
    // at least one row is handled even when the deadline has passed before the first
    const late = await runImport(db, tenant.id, who, [{ business: "Zeta Florist", city: "Queens", state: "NY", row: 9 }], "x.csv", { deadline: 1, clock: () => 99 });
    expect(late.done).toBe(1);
  });
});

describe("Import all", () => {
  it("one button for both groups in order, one overall bar, Resume from the row reached, Starting… before the first answer", async () => {
    const { readFileSync } = await import("node:fs");
    const v = readFileSync(`${process.cwd()}/app/leads/import/import-view.tsx`, "utf8");
    expect(v).toMatch(/const ORDER: Batch\[\] = \["email", "listing"\]/);
    expect(v).toMatch(/Import all \(\{n\(allRows\)\} rows\)/);
    expect(v).toMatch(/Importing \$\{n\(overall\.done\)\} of \$\{n\(overall\.total\)\}/);
    expect(v).toMatch(/let at = handledRef\.current\[batch\] \?\? 0;/);
    expect(v).toMatch(/stopped\.all \? runAll\(\) : run\(stopped\.batch\)/);
    expect(v).toMatch(/"Starting…"/);
    expect(v).toMatch(/serverError\(r\.status, text\)/);
  });
});
