import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { BOTS_DIR, CODE_ROOT, listBots } from "@/lib/bots";
import { allFinds, asksAsModel, attachRefusal, deletedKeys, findRows, handSavedKeys, slugOfName, withCorrection, withHandFind, withoutCorrection, withoutHandFind, type HandKey } from "@/lib/find-keys";
import { keyUsers } from "@/lib/key-users";
import { keyOverview } from "@/lib/key-overview";
import { fixKeyMode, keyFileModes, moveKeyFile } from "@/lib/key-files";
import { cleanKey, KEYS_DIR, saveKey, testKey, type ProviderInfo } from "@/lib/keys";
import { needsTermsScript, TERMS_FIRST } from "@/lib/ext-key-terms";
import { WEB_SAYS, webAnswer } from "@/lib/provider-models";
import { chainKeys, changeVerdicts, isTextModel, modelBases, modelIdsOf, readVerdicts, withMark, withNoKeyMark, withoutFindMark, withoutMark, withUnusableFinds, type Mark, type VerdictFile } from "@/lib/provider-finds";
import { sameOrigin } from "@/lib/same-origin";
import { noteIsFree } from "@/lib/key-no-bill";

const NO_STORE = { "cache-control": "no-store" };
const FINDS = () => path.join(/*turbopackIgnore: true*/ BOTS_DIR, "common-data", "providers-found.md");
const VERDICTS = () => path.join(/*turbopackIgnore: true*/ BOTS_DIR, "common-data", "provider-verdicts.json");
const SLUG = /^[a-z0-9][a-z0-9._-]{0,60}$/;
const lastTest = new Map<string, number>();

async function keyNames(): Promise<Set<string>> {
  try {
    return new Set((await readdir(/*turbopackIgnore: true*/ KEYS_DIR)).filter((f) => f.endsWith(".key")).map((f) => f.slice(0, -4)));
  } catch {
    return new Set();
  }
}

/** A public https endpoint only: never this Mac or a private network. */
function publicEndpoint(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" || u.username || u.password) return null;
    if (/^(localhost|.*\.local|.*\.internal|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[)/i.test(u.hostname)) return null;
    return u.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

/** The base that lists models (modelBases: the address tidied, else with /v1 added) and its model ids in any of the usual
 *  shapes (modelIdsOf); `refused` when the right place said no to the key. Google's Gemini address takes the key in its
 *  own header. */
async function findModels(endpoint: string, key: string): Promise<{ base: string; ids: string[]; refused?: boolean; web?: "html" | "botcheck" } | null> {
  let web: "html" | "botcheck" | undefined;
  for (const b of modelBases(endpoint)) {
    try {
      const gemini = /generativelanguage\.googleapis\.com/.test(b);
      const r = await fetch(`${b}/models`, { headers: gemini ? { "x-goog-api-key": key } : { authorization: `Bearer ${key}` }, cache: "no-store", signal: AbortSignal.timeout(15000) });
      const body = await r.text();
      const w = webAnswer(body.slice(0, 4000), r.headers.get("content-type") ?? "");
      if (w) {
        web = web === "botcheck" ? web : w;
        continue;
      }
      if (r.status === 401 || r.status === 403) return { base: b, ids: [], refused: true }; // the right place, the key refused
      if (!r.ok) continue;
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(body);
      } catch {
        /* not JSON */
      }
      const ids = modelIdsOf(parsed).filter(isTextModel);
      if (ids.length) return { base: b, ids };
    } catch {
      /* try the next */
    }
  }
  return web ? { base: endpoint, ids: [], web } : null;
}

async function findInputs() {
  const [md, keys, toml, providers, deleted] = await Promise.all([
    readFile(/*turbopackIgnore: true*/ FINDS(), "utf8").catch(() => ""), keyNames(),
    readFile(/*turbopackIgnore: true*/ path.join(BOTS_DIR, "common-data", "configs", "web-bots.toml"), "utf8").catch(() => ""),
    readFile(/*turbopackIgnore: true*/ path.join(BOTS_DIR, "common-data", "providers.toml"), "utf8").catch(() => ""),
    readdir(/*turbopackIgnore: true*/ path.join(KEYS_DIR, "deleted")).catch(() => [] as string[]),
  ]);
  return { md, keys, chain: chainKeys(toml, providers), deleted };
}
type Inputs = Awaited<ReturnType<typeof findInputs>>;
const rowsOf = (i: Inputs, file: VerdictFile) => findRows({ md: i.md, file, keys: i.keys, chain: i.chain, deleted: i.deleted });

async function handKeysNow(i: Inputs, file: VerdictFile): Promise<HandKey[] | null> {
  const overview = await listBots().then((b) => keyOverview(b)).catch(() => null);
  if (!overview) return null;
  const claimed = new Set(overview.rows.filter((r) => r.file && (r.kind !== "Other" || r.usedBy.length > 0 || (r.liveUsers ?? []).length > 0)).map((r) => r.name));
  return handSavedKeys({ files: await keyFileModes(KEYS_DIR), claimed, finds: allFinds(i.md, file), marks: file.providers });
}

export async function GET() {
  const [i, file, overview] = await Promise.all([findInputs(), readVerdicts(VERDICTS()), listBots().then((b) => keyOverview(b)).catch(() => null)]);
  const decided = [...file.providers].sort((a, b) => b.decided_at.localeCompare(a.decided_at) || a.name.localeCompare(b.name));
  const down = (overview?.rows ?? []).filter((r) => r.available === "not working").map((r) => r.name);
  return Response.json({ finds: rowsOf(i, file), decided, tests: file.tests, down, handKeys: await handKeysNow(i, file) }, { headers: NO_STORE });
}

export async function POST(req: Request) {
  if (!(await sameOrigin(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  let b: Record<string, unknown>;
  try {
    b = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "expected JSON" }, { status: 400 });
  }
  if (b.action === "add-by-hand") {
    const kind = b.kind === "tool" ? "tool" : b.kind === "model" ? "model" : "";
    const given = typeof b.endpoint === "string" ? b.endpoint.trim() : "";
    const endpoint = given ? publicEndpoint(given) : "";
    if (endpoint === null) return Response.json({ error: "the address is a public https one, like https://api.example.com/v1" }, { status: 400 });
    const pasted = typeof b.key === "string" ? b.key.trim() : "";
    if (/[\r\n]/.test(pasted)) return Response.json({ error: "one key per file: paste a single key, one line" }, { status: 400 });
    const key = pasted ? cleanKey(pasted) : null;
    if (pasted && !key) return Response.json({ error: "that does not look like a key" }, { status: 400 });
    // a terms-first provider (Gemini, in the starter) is refused before the list changes, not after
    if (key && needsTermsScript(slugOfName(typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim().slice(0, 80) : ""))) return Response.json({ error: TERMS_FIRST }, { status: 400, headers: NO_STORE });
    const i = await findInputs();
    let added = "";
    const out = await changeVerdicts(VERDICTS(), (f) => {
      const next = withHandFind(f, allFinds(i.md, f), i.keys, { name: typeof b.name === "string" ? b.name : "", kind, endpoint });
      if (typeof next !== "string") added = next.by_hand?.at(-1)?.slug ?? "";
      return next;
    });
    if (typeof out === "string") return Response.json({ error: out }, { status: 400 });
    if (key) await saveKey({ name: added, auto: false, note: "", model: "", baseUrl: "", kind: "", keyFile: path.join(KEYS_DIR, `${added}.key`), hasKey: false }, key);
    return Response.json({ ok: true, slug: added, file: key ? `common-data/keys/${added}.key` : null, ending: key ? key.slice(-4) : null }, { headers: NO_STORE });
  }
  if (b.action === "mark-unusable") {
    const slugs = Array.isArray(b.slugs) ? b.slugs.filter((s): s is string => typeof s === "string").map((s) => s.trim().toLowerCase()) : [];
    const i = await findInputs();
    // checked against the marks inside the lock, so two tabs cannot mark the same find twice
    const out = await changeVerdicts(VERDICTS(), (f) => withUnusableFinds(f, rowsOf(i, f), slugs, typeof b.reason === "string" ? b.reason : ""));
    if (typeof out === "string") return Response.json({ error: out }, { status: 400 });
    return Response.json({ ok: true, marked: new Set(slugs).size }, { headers: NO_STORE });
  }
  const slug = typeof b.slug === "string" ? b.slug.trim().toLowerCase() : "";
  if (!SLUG.test(slug)) return Response.json({ error: "no such key name" }, { status: 400 });
  if (b.action === "set-endpoint" || b.action === "clear-endpoint") {
    const endpoint = b.action === "set-endpoint" ? publicEndpoint(b.endpoint) : "";
    if (endpoint === null) return Response.json({ error: "the address is a public https one, like https://api.example.com/v1" }, { status: 400 });
    const { md } = await findInputs();
    const out = await changeVerdicts(VERDICTS(), (f) => (b.action === "set-endpoint" ? withCorrection(f, allFinds(md, f), slug, endpoint) : withoutCorrection(f, slug)));
    if (typeof out === "string") return Response.json({ error: out }, { status: 400 });
    return Response.json({ ok: true }, { headers: NO_STORE });
  }
  if (b.action === "remove-by-hand") {
    const out = await changeVerdicts(VERDICTS(), (f) => withoutHandFind(f, slug));
    if (typeof out === "string") return Response.json({ error: out }, { status: 400 });
    return Response.json({ ok: true }, { headers: NO_STORE });
  }
  if (b.action === "fix-permissions") {
    try {
      await fixKeyMode(slug, KEYS_DIR);
    } catch (err) {
      return Response.json({ error: err instanceof Error ? err.message : "could not change it" }, { status: 400 });
    }
    return Response.json({ ok: true, mode: "600" }, { headers: NO_STORE });
  }
  if (b.action === "attach-key") {
    const from = typeof b.from === "string" ? b.from.trim().toLowerCase() : "";
    if (!SLUG.test(from)) return Response.json({ error: "no such key name" }, { status: 400 });
    const [i, file] = await Promise.all([findInputs(), readVerdicts(VERDICTS())]);
    const hand = await handKeysNow(i, file);
    if (!hand) return Response.json({ error: "the key list could not be read just now; try again in a moment" }, { status: 503 });
    const users = (await keyUsers([from], BOTS_DIR, CODE_ROOT, homedir())).get(from) ?? [];
    const no = attachRefusal({ key: from, slug, hand, finds: allFinds(i.md, file), keys: i.keys, users });
    if (no) return Response.json({ error: no }, { status: 409 });
    try {
      await moveKeyFile(path.join(KEYS_DIR, `${from}.key`), path.join(KEYS_DIR, `${slug}.key`), KEYS_DIR);
    } catch (err) {
      return Response.json({ error: err instanceof Error ? err.message : "could not rename it" }, { status: 409 });
    }
    return Response.json({ ok: true, file: `common-data/keys/${slug}.key` }, { headers: NO_STORE });
  }
  if (b.action === "restore-key") {
    const [i, file] = await Promise.all([findInputs(), readVerdicts(VERDICTS())]);
    const row = rowsOf(i, file).find((r) => r.slug === slug);
    if (!row?.removed) return Response.json({ error: "no deleted key of this find's: reload the page" }, { status: 400 });
    const name = row.removed.file.replace(/\.key$/, "");
    const stored = deletedKeys(i.deleted).find((d) => d.name === name);
    if (!stored) return Response.json({ error: "that deleted key is no longer there" }, { status: 404 });
    try {
      await moveKeyFile(path.join(KEYS_DIR, "deleted", stored.stored), path.join(KEYS_DIR, `${name}.key`), KEYS_DIR);
    } catch (err) {
      return Response.json({ error: err instanceof Error ? err.message : "could not restore it" }, { status: 409 });
    }
    return Response.json({ ok: true, file: `common-data/keys/${name}.key` }, { headers: NO_STORE });
  }
  const keyName = typeof b.keyName === "string" && SLUG.test(b.keyName.trim().toLowerCase()) ? b.keyName.trim().toLowerCase() : slug;
  const keyFile = path.join(KEYS_DIR, `${b.action === "save" ? slug : keyName}.key`);

  const findOf = async () => {
    const [{ md }, file] = await Promise.all([findInputs(), readVerdicts(VERDICTS())]);
    return { find: allFinds(md, file).find((x) => x.slug === slug) ?? null, corrected: !!file.corrections?.[slug] };
  };
  const NOT_A_MODEL = "This one is not a model provider (a tool, or no API address yet): there is no model to list or test.";
  if (b.action === "test" || b.action === "real-test") {
    const real = b.action === "real-test";
    const { find, corrected } = await findOf();
    const freeNote = find?.free ?? "";
    const isModel = !find || asksAsModel(find, corrected);
    if (!isModel) return Response.json({ error: NOT_A_MODEL }, { status: 400 });
    if (real && !(find && isModel && noteIsFree(freeNote)))
      return Response.json({ error: "A real test is only for a model provider whose free terms say it is free: its notes do not, so nothing was called." }, { status: 400 });
    let endpoint = publicEndpoint(b.endpoint);
    if (!endpoint) return Response.json({ error: "the endpoint is a public https address, like https://api.example.com/v1" }, { status: 400 });
    let model = typeof b.model === "string" ? b.model.trim().slice(0, 120) : "";
    if (Date.now() - (lastTest.get(slug) ?? 0) < 5000) return Response.json({ error: "one test every few seconds" }, { status: 429 });
    lastTest.set(slug, Date.now());
    const key = b.key ? cleanKey(b.key) : cleanKey(await readFile(/*turbopackIgnore: true*/ keyFile, "utf8").catch(() => ""));
    if (!key) return Response.json({ error: b.key ? "that does not look like a key" : "paste the key first (none is saved for it)" }, { status: 400 });
    const gemini = /generativelanguage\.googleapis\.com/.test(endpoint);
    if (!gemini) {
      const found = await findModels(endpoint, key);
      if (found?.web) return Response.json({ ok: false, level: "error", message: WEB_SAYS[found.web] }, { headers: NO_STORE });
      if (found) {
        endpoint = found.base;
        if (!model || /\s/.test(model) || (found.ids.length && !found.ids.includes(model))) model = found.ids[0] ?? model;
      }
    }
    if (!model || /\s/.test(model)) {
      const page = /^https:\/\/(www\.)?[^/]+\.(com|ai|io|dev|org|net)\/(features|pricing|docs|blog|products?)\b/i.test(endpoint) || !/api|inference|\/v\d/i.test(endpoint);
      return Response.json({ error: `No model list at ${endpoint} or ${endpoint}/v1${page ? ": this looks like the provider's web page, not its API address. Put the API address from its docs in Endpoint (an OpenAI client's base_url)" : ""}, or type a model id in Model to ask.` }, { status: 400 });
    }
    const p: ProviderInfo = { name: slug, auto: false, note: freeNote, model, baseUrl: endpoint, kind: gemini ? "gemini" : "openai", keyFile, hasKey: true };
    const tested = real ? await testKey(p, key, { mayChat: true }) : await testKey(p, key, { realTest: isModel && noteIsFree(freeNote) });
    const result = { ...tested, message: `${real ? "Real test: " : ""}${tested.message} (${endpoint}, ${model})` };
    if (tested.level !== "untested") await changeVerdicts(VERDICTS(), (f) => ({ ...f, tests: { ...f.tests, [slug]: { at: new Date().toISOString().slice(0, 19), ok: result.ok, level: result.level, message: result.message, endpoint, model } } }));
    return Response.json(result, { headers: NO_STORE });
  }
  if (b.action === "models") {
    const asked = await findOf();
    if (asked.find && !asksAsModel(asked.find, asked.corrected)) return Response.json({ error: NOT_A_MODEL }, { status: 400 });
    const endpoint = publicEndpoint(b.endpoint);
    if (!endpoint) return Response.json({ error: "the endpoint is a public https address, like https://api.example.com/v1" }, { status: 400 });
    const key = b.key ? cleanKey(b.key) : cleanKey(await readFile(/*turbopackIgnore: true*/ keyFile, "utf8").catch(() => ""));
    if (!key) return Response.json({ error: "paste the key first (none is saved for it)" }, { status: 400 });
    const found = await findModels(endpoint, key);
    if (found?.web) return Response.json({ error: WEB_SAYS[found.web] }, { status: 404 });
    if (found?.refused) return Response.json({ error: `${found.base} refused this key (401 or 403): check the key, or that it is for this address.` }, { status: 404 });
    if (!found) return Response.json({ error: `No model list at ${modelBases(endpoint).join(" or ")}: this address may be the provider's website, not its API. Type its API address from the provider's docs, or type the model id.` }, { status: 404 });
    return Response.json({ base: found.base, ids: found.ids }, { headers: NO_STORE });
  }
  if (b.action === "save") {
    if (typeof b.key === "string" && /[\r\n]/.test(b.key.trim())) return Response.json({ error: "one key per file: paste a single key, one line" }, { status: 400 });
    if (needsTermsScript(slug)) return Response.json({ error: TERMS_FIRST }, { status: 400, headers: NO_STORE });
    const key = cleanKey(b.key);
    if (!key) return Response.json({ error: "that does not look like a key" }, { status: 400 });
    await saveKey({ name: slug, auto: false, note: "", model: "", baseUrl: "", kind: "", keyFile, hasKey: false }, key);
    const answered = !!(await readVerdicts(VERDICTS())).tests[slug]?.ok;
    return Response.json({ ok: true, file: `common-data/keys/${slug}.key`, ending: key.slice(-4), answered }, { headers: NO_STORE });
  }
  if (b.action === "mark") {
    const m: Mark = {
      name: typeof b.name === "string" ? b.name : slug, slug, verdict: b.verdict === "usable" ? "usable" : b.verdict === "unusable" ? "unusable" : b.verdict === "rejected" ? "rejected" : ("" as never),
      note: typeof b.note === "string" ? b.note : "", kind: b.kind === "tool" ? "tool" : b.kind === "model" ? "model" : undefined,
      url: typeof b.url === "string" && b.url.trim() ? b.url.trim() : undefined, free: typeof b.free === "string" ? b.free : undefined,
      publicNote: b.publicNote === true,
    };
    const out = await changeVerdicts(VERDICTS(), (f) => withMark(f, m));
    if (typeof out === "string") return Response.json({ error: out }, { status: 400 });
    return Response.json({ ok: true }, { headers: NO_STORE });
  }
  if (b.action === "unmark") {
    const out = await changeVerdicts(VERDICTS(), (f) => withoutMark(f, slug, typeof b.name === "string" ? b.name : slug));
    if (typeof out === "string") return Response.json({ error: out }, { status: 400 });
    return Response.json({ ok: true }, { headers: NO_STORE });
  }
  if (b.action === "mark-no-key") {
    const keys = await keyNames();
    const out = await changeVerdicts(VERDICTS(), (f) => withNoKeyMark(f, { slug, name: typeof b.name === "string" ? b.name : slug, kind: b.kind === "tool" ? "tool" : "model" }, keys, typeof b.reason === "string" ? b.reason : ""));
    if (typeof out === "string") return Response.json({ error: out }, { status: 400 });
    return Response.json({ ok: true }, { headers: NO_STORE });
  }
  if (b.action === "undo-unusable") {
    const out = await changeVerdicts(VERDICTS(), (f) => withoutFindMark(f, slug, typeof b.name === "string" ? b.name : slug));
    if (typeof out === "string") return Response.json({ error: out }, { status: 400 });
    return Response.json({ ok: true }, { headers: NO_STORE });
  }
  return Response.json({ error: "no such action" }, { status: 400 });
}
