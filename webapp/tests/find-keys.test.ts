import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097
import * as findKeys from "../lib/find-keys.ts";
// @ts-expect-error TS5097
import { fixKeyMode, keyFileModes, moveKeyFile } from "../lib/key-files.ts";
// @ts-expect-error TS5097
import * as providerFinds from "../lib/provider-finds.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, (...a: any[]) => any>;
const { allFinds, asksAsModel, attachRefusal, deletedKeys, findRows, handSavedKeys, isNewFind, keyNamesFor, slugOfName, withCorrection, withHandFind, withoutCorrection, withoutHandFind } = findKeys as unknown as Loose;
const { parseFinds, withUnusableFinds } = providerFinds as unknown as Loose;

const MD = `# Free AI providers and tools the scout has found

## Lattice Search

Found 2026-10-03. A search tool, not a model provider.

- **Kind:** tool
- **Website:** https://search.lattice.example/mcp
- **Free terms:** Free hosted MCP server

## Lattice Search API

Found 2026-11-20. A search tool, not a model provider.

- **Kind:** tool
- **Website:** https://lattice.example
- **Free terms:** signup credits; $5 monthly credits with card on file

## CheckMail1

Found 2026-11-19. A tool.

- **Kind:** tool
- **Website:** https://checkmail1.example/
- **Free terms:** 100 checks a day, no card

## OpenCode Zen

Found 2026-11-24. A page that talks about free AI, no API found: no key to get.

- **Kind:** no API found (API check 2026-11-24: a web page, not an API address)
- **Website:** https://freeaiapi.org/endpoint/opencode/
- **Free terms:** Unlimited free access via GitHub login; no card required.
- **Models:** MiMo 2.6 Pro

## Newcomer AI

Found 2026-11-10. Suggested key file: \`~/bots/common-data/keys/newcomer-ai.key\`.

- **Kind:** model provider
- **Endpoint:** https://api.newcomer.example/v1
- **Free terms:** free, no card

## Firecrawl

Found 2026-11-01.

- **Kind:** tool
- **Website:** https://firecrawl.example/

**Declined 2026-11-02:** asks for a card.
`;
const PARALLEL_MARK = { name: "Lattice", slug: "lattice", kind: "tool" as const, url: "https://lattice.example/", free: "", note: "card on file: out of every search order", verdict: "rejected" as const, decided_at: "2026-11-24T19:45:00", by: "a mark on paper", public_note: false, listed: false };
const FILE = { version: 1 as const, providers: [PARALLEL_MARK], tests: {} };
const DELETED = ["lattice-search-api.key.20261124193354", "lattice.key.20261124194318", "openrouter.key.20261112-202403", "examplemail.1795177572802.key", "firecrawl.key.20261103101500"];
const rows = (over: { file?: unknown; keys?: string[]; deleted?: string[] } = {}) =>
  findRows({ md: MD, file: over.file ?? FILE, keys: new Set(over.keys ?? []), chain: [], deleted: over.deleted ?? DELETED });
const row = (rs: ReturnType<typeof rows>, slug: string) => rs.find((r: { slug: string }) => r.slug === slug)!;

test("a tool's and a page's website is read for the card; a tool is never asked as a model, a no-API find only once an address was entered", () => {
  const finds = parseFinds(MD);
  const of = (slug: string) => finds.find((f: { slug: string }) => f.slug === slug)!;
  assert.equal(of("checkmail1").site, "https://checkmail1.example/");
  assert.equal(of("checkmail1").endpoint, "");
  assert.equal(of("newcomer-ai").site, undefined);
  assert.equal(asksAsModel(of("checkmail1"), false), false);
  assert.equal(asksAsModel(of("checkmail1"), true), false);
  assert.equal(asksAsModel(of("opencode-zen"), false), false);
  assert.equal(asksAsModel(of("opencode-zen"), true), true);
  assert.equal(asksAsModel(of("newcomer-ai"), false), true);
  assert.equal(asksAsModel({ kind: "" }, false), true);
  assert.equal(asksAsModel(null, true), false);
});

test("an API address for a \"no API found\" find is kept as a correction beside the Scout's note, and can be taken back", () => {
  const finds = parseFinds(MD);
  const now = new Date("2026-11-25T18:30:00Z");
  const out = withCorrection(FILE, finds, "opencode-zen", "https://opencode.example/zen/v1", now);
  assert.deepEqual(out.corrections, { "opencode-zen": { endpoint: "https://opencode.example/zen/v1", at: "2026-11-25T18:30:00", by: "set on the dashboard" } });
  assert.deepEqual(out.providers, FILE.providers); // no mark is made or changed
  const r = row(rows({ file: out }), "opencode-zen");
  assert.equal(r.kind, "none"); // the Scout's record stays as it is
  assert.equal(r.endpoint, "");
  assert.equal(r.correction.endpoint, "https://opencode.example/zen/v1");
  assert.equal(row(rows(), "opencode-zen").correction, null);
  assert.match(withCorrection(FILE, finds, "checkmail1", "https://x.example/v1"), /no API found/);
  assert.equal(withCorrection(FILE, finds, "nobody", "https://x.example/v1"), "no such find");
  assert.deepEqual(withoutCorrection(out, "opencode-zen").corrections, {});
  assert.equal(withoutCorrection(FILE, "opencode-zen"), "no address was entered for it");
});

test("a provider or tool added by hand becomes a card; a name already a find, a mark or a key on file is refused", () => {
  const finds = parseFinds(MD);
  const now = new Date("2026-11-25T18:30:00Z");
  const out = withHandFind(FILE, finds, new Set(["groq"]), { name: "  Pollinations  AI ", kind: "model", endpoint: "https://gen.pollinations.example/v1" }, now);
  assert.deepEqual(out.by_hand, [{ name: "Pollinations AI", slug: "pollinations-ai", kind: "model", endpoint: "https://gen.pollinations.example/v1", added_at: "2026-11-25T18:30:00", by: "set on the dashboard" }]);
  assert.equal(slugOfName("OCR.space Free"), "ocr-space-free");
  const all = allFinds(MD, out);
  const mine = all.find((f: { slug: string }) => f.slug === "pollinations-ai");
  assert.deepEqual([mine.byHand, mine.kind, mine.endpoint, mine.found, mine.free], [true, "model", "https://gen.pollinations.example/v1", "2026-11-25", ""]);
  assert.equal(all.length, finds.length + 1);
  // with its key saved it is a card with a key on file; without one it is a new find's card
  assert.equal(row(rows({ file: out, keys: ["pollinations-ai"] }), "pollinations-ai").onFile.file, "pollinations-ai.key");
  assert.equal(isNewFind(row(rows({ file: out }), "pollinations-ai")), true);
  // a tool may have no address; a model provider needs one
  assert.equal(typeof withHandFind(FILE, finds, new Set(), { name: "OCR.space", kind: "tool", endpoint: "" }), "object");
  assert.match(withHandFind(FILE, finds, new Set(), { name: "Some Model", kind: "model", endpoint: "" }), /API address/);
  assert.match(withHandFind(FILE, finds, new Set(), { name: "Some Model", kind: "", endpoint: "" }), /model provider or a tool/);
  assert.match(withHandFind(FILE, finds, new Set(), { name: "x", kind: "tool", endpoint: "" }), /name/);
  // nothing doubled, nothing overwritten
  assert.match(withHandFind(FILE, finds, new Set(), { name: "checkmail1", kind: "tool", endpoint: "" }), /already on the list/);
  assert.match(withHandFind(FILE, finds, new Set(), { name: "Lattice", kind: "tool", endpoint: "" }), /already has a mark/);
  assert.match(withHandFind(FILE, finds, new Set(["groq"]), { name: "Groq", kind: "tool", endpoint: "" }), /groq\.key is already on file/);
  assert.match(withHandFind(out, allFinds(MD, out), new Set(), { name: "Pollinations AI", kind: "tool", endpoint: "" }), /already on the list/);
  // taken off the list again: the entry and any address entered for it go, nothing else
  const off = withoutHandFind(out, "pollinations-ai");
  assert.deepEqual([off.by_hand, off.providers], [[], FILE.providers]);
  assert.equal(withoutHandFind(FILE, "checkmail1"), "it was not added by hand");
});

test("a find whose key was deleted is \"Removed by you\", not new, with the date, the file and the mark's reason (Lattice)", () => {
  assert.deepEqual(deletedKeys(DELETED).map((d: { name: string; at: string }) => [d.name, d.at]), [
    ["lattice", "2026-11-24 19:43"], ["lattice-search-api", "2026-11-24 19:33"], ["firecrawl", "2026-11-03 10:15"],
  ]); // newest first; files not named as Delete names them are left alone
  const rs = rows();
  // its own deleted key first; the reason comes from the mark by the deleted key's name
  assert.deepEqual(row(rs, "lattice-search-api").removed, { file: "lattice-search-api.key", at: "2026-11-24 19:33", note: "card on file: out of every search order" });
  assert.deepEqual(row(rs, "lattice-search").removed, { file: "lattice.key", at: "2026-11-24 19:43", note: "card on file: out of every search order" });
  assert.deepEqual(keyNamesFor({ name: "Lattice Search API", slug: "lattice-search-api" }, ["lattice", "lattice-search-api", "latt", "groq"]), ["lattice-search-api", "lattice"]);
  const fresh = rs.filter(isNewFind).map((r: { slug: string }) => r.slug);
  assert.deepEqual(fresh.sort(), ["checkmail1", "newcomer-ai", "opencode-zen"]); // neither Lattice counts as new
  // a find declined in the Scout's list stays in its own list, deleted key or not
  assert.equal(row(rs, "firecrawl").removed, null);
  assert.ok(row(rs, "firecrawl").declined);
  // a key on file again (restored): no longer removed, it is in use
  const back = rows({ keys: ["lattice-search-api"] });
  assert.deepEqual([row(back, "lattice-search-api").removed, row(back, "lattice-search-api").onFile.file], [null, "lattice-search-api.key"]);
  // nothing deleted, nothing removed
  assert.equal(row(rows({ deleted: [] }), "lattice-search-api").removed, null);
});

test("a mark set from the Finds tab is still `rejected`, never a public verdict, with the new rows", () => {
  const out = withUnusableFinds(FILE, rows(), ["checkmail1"], "too small", new Date("2026-11-25T18:30:00Z"));
  const made = out.providers.at(-1);
  assert.deepEqual([made.slug, made.verdict, made.public_note], ["checkmail1", "rejected", false]);
});

test("keys saved by hand are the .key files nothing names, with open permissions said and the find they likely belong to", () => {
  const finds = parseFinds(MD);
  const files = [
    { name: "groq", mode: 0o100600 }, // a provider the bots know
    { name: "kaggle", mode: 0o100600 }, // code on this Mac names it
    { name: "newcomer-ai", mode: 0o100644 }, // a find's own key name
    { name: "lattice", mode: 0o100600 }, // a mark's key name
    { name: "opencode", mode: 0o100644 }, // saved by hand: the card would have named it opencode-zen.key
    { name: "mystery", mode: 0o100600 }, // saved by hand, no find like it
    { name: "ocrexample", mode: 0o100640 },
  ];
  const hand = handSavedKeys({ files, claimed: new Set(["groq", "kaggle"]), finds, marks: FILE.providers });
  assert.deepEqual(hand, [
    { name: "mystery", file: "mystery.key", mode: null, suggest: null },
    { name: "ocrexample", file: "ocrexample.key", mode: "640", suggest: null },
    { name: "opencode", file: "opencode.key", mode: "644", suggest: "opencode-zen" },
  ]);
  // tying one to a find: only from this list, to a find, never over a key on file, never a key something uses by this name
  const ok = { key: "opencode", slug: "opencode-zen", hand, finds, keys: new Set(files.map((f) => f.name)), users: [] as string[] };
  assert.equal(attachRefusal(ok), null);
  assert.match(attachRefusal({ ...ok, key: "groq" })!, /not among the keys saved by hand/);
  assert.equal(attachRefusal({ ...ok, slug: "nobody" }), "no such find");
  assert.match(attachRefusal({ ...ok, slug: "newcomer-ai" })!, /newcomer-ai\.key is already on file: nothing is overwritten/);
  assert.match(attachRefusal({ ...ok, users: ["the providers file providers.toml"] })!, /in use under this name \(the providers file providers\.toml\)/);
});

test("a key file moves without being overwritten or left open, only inside the keys folder; permissions are fixed in place", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "find-keys-1000-"));
  const dir = path.join(root, "keys");
  mkdirSync(path.join(dir, "deleted"), { recursive: true });
  const write = (rel: string, text: string, mode: number) => {
    writeFileSync(path.join(dir, rel), text);
    chmodSync(path.join(dir, rel), mode);
  };
  write("opencode.key", "made-up-key-one", 0o644);
  write("taken.key", "made-up-key-two", 0o600);
  write("deleted/lattice.key.20261124194318", "made-up-key-three", 0o600);
  const mode = (rel: string) => (statSync(path.join(dir, rel)).mode & 0o777).toString(8);

  assert.deepEqual((await keyFileModes(dir)).map((k: { name: string; mode: number }) => [k.name, (k.mode & 0o777).toString(8)]).sort(), [["opencode", "644"], ["taken", "600"]]);
  // never over another key: both files stay as they were
  await assert.rejects(moveKeyFile(path.join(dir, "opencode.key"), path.join(dir, "taken.key"), dir), /nothing is overwritten/);
  assert.equal(readFileSync(path.join(dir, "taken.key"), "utf8"), "made-up-key-two");
  assert.equal(existsSync(path.join(dir, "opencode.key")), true);
  // never out of the keys folder, and never a file that is not there
  await assert.rejects(moveKeyFile(path.join(dir, "opencode.key"), path.join(root, "elsewhere.key"), dir), /only inside the keys folder/);
  await assert.rejects(moveKeyFile(path.join(root, "x.key"), path.join(dir, "y.key"), dir), /only inside the keys folder/);
  await assert.rejects(moveKeyFile(path.join(dir, "missing.key"), path.join(dir, "y.key"), dir), /no such key file/);
  // a link is not a key file
  symlinkSync(path.join(dir, "taken.key"), path.join(dir, "link.key"));
  await assert.rejects(moveKeyFile(path.join(dir, "link.key"), path.join(dir, "y.key"), dir), /no such key file/);
  await assert.rejects(fixKeyMode("link", dir), /no such key file/);

  await moveKeyFile(path.join(dir, "opencode.key"), path.join(dir, "opencode-zen.key"), dir);
  assert.deepEqual([existsSync(path.join(dir, "opencode.key")), readFileSync(path.join(dir, "opencode-zen.key"), "utf8"), mode("opencode-zen.key")], [false, "made-up-key-one", "600"]);
  // a deleted key back under the name it had
  await moveKeyFile(path.join(dir, "deleted", "lattice.key.20261124194318"), path.join(dir, "lattice.key"), dir);
  assert.deepEqual([existsSync(path.join(dir, "deleted", "lattice.key.20261124194318")), readFileSync(path.join(dir, "lattice.key"), "utf8"), mode("lattice.key")], [false, "made-up-key-three", "600"]);
  // permissions fixed in place
  write("ocrexample.key", "made-up-key-four", 0o644);
  await fixKeyMode("ocrexample", dir);
  assert.deepEqual([mode("ocrexample.key"), readFileSync(path.join(dir, "ocrexample.key"), "utf8")], ["600", "made-up-key-four"]);
  await assert.rejects(fixKeyMode("nobody", dir), /no such key file/);
});
