// New finds and the owner's marks: every free API the Scout records in common-data/providers-found.md shows on
// Settings > Key providers until the owner marks it usable or unusable, with a note. The marks live in
// common-data/provider-verdicts.json; an install that publishes a free-API list builds it from them. A test is the Key providers page's own (list models, a one-token answer)
// and is kept beside the marks. Pure parsing first, the files after; self-contained for the node tests.
import { mkdir, readFile, rename, rmdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { quickMark, SET_ON_DASHBOARD } from "./provider-models.ts";
// @ts-expect-error TS5097 -- the same
import { providerTables } from "./provider-tables.ts";

export type Find = {
  name: string;
  slug: string; // the key file's name without .key
  found: string;
  endpoint: string;
  free: string;
  models: string[];
  why: string;
  sources: string[];
  kind?: FindKind;
  site?: string;
  byHand?: boolean;
};
export type FindKind = "model" | "tool" | "none" | "";
/** The Kind line's words, read loosely (pure). */
export function kindOf(words: string): FindKind {
  const w = words.toLowerCase();
  if (!w.trim()) return "";
  if (/no api|none|not found/.test(w)) return "none";
  if (/tool|search|email|verif|scrap|enrich/.test(w)) return "tool";
  if (/model|llm|provider|inference/.test(w)) return "model";
  return "";
}

export type Verdict = {
  name: string;
  slug: string;
  kind: "model" | "tool";
  url: string;
  free: string;
  note: string;
  verdict: "usable" | "unusable" | "rejected"; // rejected: hidden from Finds, never on a public list
  status?: "in use" | "not answering" | "verified" | "caveat";
  decided_at: string;
  by: string;
  public_note?: boolean; // the note goes on a public list only when it was ticked; only this decides
  listed?: boolean;
  terms_off?: boolean;
  private_note?: string;
  public_note_from?: unknown;
};
export type TestLine = { at: string; ok: boolean; level: string; message: string; endpoint: string; model: string };
export type Correction = { endpoint: string; at: string; by: string };
export type HandFind = { name: string; slug: string; kind: "model" | "tool"; endpoint: string; added_at: string; by: string };
export type VerdictFile = { _about?: string; version: 1; providers: Verdict[]; tests: Record<string, TestLine>; corrections?: Record<string, Correction>; by_hand?: HandFind[] };

export const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]/g, "");
const SLUG = /^[a-z0-9][a-z0-9._-]{0,60}$/;
const URL_RE = /https?:\/\/[^\s)>`"]+/g;

export function parseFinds(md: string): Find[] {
  const out = new Map<string, Find>();
  const parts = md.split(/^## /m).slice(1);
  for (const part of parts) {
    const [head, ...rest] = part.split("\n");
    const name = head.trim();
    if (!name || /^\d{4}-\d{2}-\d{2}\b/.test(name)) continue; // an owner's dated note, not a provider
    const body = rest.join("\n");
    const field = (label: string) => body.match(new RegExp(`^- \\*\\*${label}:\\*\\*\\s*(.+)$`, "mi"))?.[1].trim() ?? "";
    const keyFile = body.match(/keys\/([a-z0-9._-]+)\.key/i)?.[1]?.toLowerCase();
    const found = body.match(/\bFound\b[^\n]*?(\d{4}-\d{2}-\d{2})/)?.[1] ?? "";
    const srcAt = body.search(/^Sources:/m);
    const sources = srcAt >= 0 ? [...body.slice(srcAt).matchAll(URL_RE)].map((m) => m[0].replace(/[.,;]+$/, "")) : [];
    const why = body.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("- ") && !/^Found\b|^Sources:/.test(l)).join(" ").slice(0, 400);
    const endpoint = (field("Endpoint").match(URL_RE)?.[0] ?? "").replace(/[.,;]+$/, "");
    const site = (field("Website").match(URL_RE)?.[0] ?? "").replace(/[.,;]+$/, "");
    const f: Find = {
      name, slug: keyFile && SLUG.test(keyFile) ? keyFile : name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60),
      found, endpoint, free: field("Free terms").slice(0, 400), models: field("Models").split(/,\s*/).map((m) => m.trim()).filter(Boolean).slice(0, 12), why, sources: [...new Set(sources)].slice(0, 6),
      kind: kindOf(field("Kind")),
      ...(site ? { site } : {}),
    };
    const k = norm(name);
    const before = out.get(k);
    out.set(k, before ? { ...f, found: before.found && (!f.found || before.found < f.found) ? before.found : f.found } : f);
  }
  return [...out.values()];
}

/** The owner's mark for a find, matched by key name or by name. */
export function verdictFor(f: { name: string; slug: string }, list: Verdict[]): Verdict | null {
  const keys = new Set([norm(f.name), norm(f.slug)]);
  return list.find((v) => keys.has(norm(v.slug)) || keys.has(norm(v.name))) ?? null;
}

export type FindRow = Find & {
  hasKey: boolean; test: TestLine | null; onFile: { file: string; slug: string } | null; declined?: DeclinedNote | null;
  correction?: Correction | null;
  removed?: RemovedKey | null;
};
/** The deleted key of a find: the file name it had, when it was deleted (local "YYYY-MM-DD HH:MM"), and the note of the
 *  mark that records the removal, when there is one. */
export type RemovedKey = { file: string; at: string; note: string };
export type DeclinedNote = { reason: string; at: string };

export function chainKeys(toml: string, providersToml = ""): { name: string; host: string; file: string }[] {
  const out: { name: string; host: string; file: string }[] = [];
  const tables = providerTables(providersToml, toml).tables as Record<string, Record<string, string>>;
  for (const [name, t] of Object.entries(tables)) {
    const base = t.base_url ?? "";
    const file = t.api_key_file ?? "";
    let host = "";
    try {
      host = base ? new URL(base).hostname : "";
    } catch {
      /* no host */
    }
    if (name) out.push({ name, host, file: file ? file.split("/").pop() ?? "" : "" });
  }
  return out;
}

const domainOf = (h: string) => h.toLowerCase().replace(/^www\./, "").split(".").slice(-2).join(".");
export const SAME_AS: Record<string, string> = { "google-ai-studio": "gemini", googleaistudio: "gemini", freeserp: "" };
export function keyOnFile(f: Find, keys: Set<string>, chain: { name: string; host: string; file: string }[]): { file: string; slug: string } | null {
  if (keys.has(f.slug)) return { file: `${f.slug}.key`, slug: f.slug };
  const byName = [...keys].find((k) => norm(k) === norm(f.name) || norm(k) === norm(f.slug));
  if (byName) return { file: `${byName}.key`, slug: byName };
  const alias = SAME_AS[f.slug] ?? SAME_AS[norm(f.name)];
  if (alias !== undefined) {
    if (alias === "") return { file: "", slug: f.slug };
    if (keys.has(alias)) return { file: `${alias}.key`, slug: alias };
  }
  const prefix = [...keys].filter((k) => norm(k).length >= 6).find((k) => norm(f.slug).startsWith(norm(k)) || norm(f.name).startsWith(norm(k)));
  if (prefix) return { file: `${prefix}.key`, slug: prefix };
  let host = "";
  try {
    host = f.endpoint ? new URL(f.endpoint).hostname : "";
  } catch {
    /* no endpoint */
  }
  if (host) {
    const c = chain.find((x) => x.host && x.file && domainOf(x.host) === domainOf(host));
    const slug = c?.file.replace(/\.key$/, "");
    if (c && slug && keys.has(slug)) return { file: c.file, slug };
  }
  return null;
}
/** Finds without a mark, newest first: what waits for the owner. */
export const KNOWN_ENDPOINTS: Record<string, { endpoint: string; model: string }> = {
  bytez: { endpoint: "https://api.bytez.com/models/v2/openai/v1", model: "Qwen/Qwen3-4B" },
};

export function newFinds(finds: Find[], file: VerdictFile, keys: Set<string>, chain: { name: string; host: string; file: string }[] = []): FindRow[] {
  return finds
    .filter((f) => !verdictFor(f, file.providers))
    .map((f) => {
      const known = KNOWN_ENDPOINTS[f.slug];
      const fixed = known ? { endpoint: known.endpoint, models: [known.model, ...f.models.filter((m) => m !== known.model)] } : {};
      const onFile = keyOnFile({ ...f, ...fixed }, keys, chain);
      return { ...f, ...fixed, hasKey: !!onFile, test: file.tests[onFile?.slug ?? f.slug] ?? file.tests[f.slug] ?? null, onFile };
    })
    .sort((a, b) => (b.found || "").localeCompare(a.found || "") || a.name.localeCompare(b.name));
}

export type Mark = { name: string; slug: string; verdict: "usable" | "unusable" | "rejected"; note: string; kind?: "model" | "tool"; url?: string; free?: string; publicNote?: boolean };
/** The marks with one more (or one changed): a name or key already marked is replaced in place. */
export function withMark(file: VerdictFile, m: Mark, now = new Date()): VerdictFile | string {
  if (!SLUG.test(m.slug)) return "that key name is not one the keys folder takes";
  if (m.verdict !== "usable" && m.verdict !== "unusable" && m.verdict !== "rejected") return "mark it usable, unusable or rejected";
  const note = m.note.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!note && m.verdict !== "rejected") return "say why in a short note";
  if (m.url && !/^https:\/\/[^\s]+$/.test(m.url)) return "the link starts with https://";
  const old = verdictFor(m, file.providers);
  const tick = m.verdict !== "rejected" && !!m.publicNote;
  const v: Verdict = {
    name: m.name.replace(/\s+/g, " ").trim().slice(0, 80) || old?.name || m.slug, slug: m.slug,
    kind: m.kind ?? old?.kind ?? "model", url: m.url ?? old?.url ?? "", free: (m.free ?? old?.free ?? "").slice(0, 400), note, verdict: m.verdict,
    ...(m.verdict === "usable" ? { status: old?.verdict === "usable" && old.status ? old.status : "verified" } : {}),
    decided_at: now.toISOString().slice(0, 19), by: SET_ON_DASHBOARD, public_note: tick, listed: tick, ...(old?.terms_off === true ? { terms_off: true } : {}),
    ...(old?.private_note ? { private_note: old.private_note } : {}),
    ...(old?.public_note_from !== undefined && old.note === note ? { public_note_from: old.public_note_from } : {}),
  };
  const providers = old ? file.providers.map((p) => (p === old ? v : p)) : [...file.providers, v];
  return { ...file, providers };
}

// ---- the files ---------------------------------------------------------------------------------------------------------
const LOCK_STALE_MS = 30_000;
export const EMPTY: VerdictFile = { version: 1, providers: [], tests: {} };

export async function readVerdicts(file: string): Promise<VerdictFile> {
  try {
    const j = JSON.parse(await readFile(/*turbopackIgnore: true*/ file, "utf8")) as Partial<VerdictFile>;
    return { ...j, version: 1, providers: Array.isArray(j.providers) ? j.providers : [], tests: j.tests && typeof j.tests === "object" ? j.tests : {} };
  } catch {
    return { ...EMPTY };
  }
}

/** Read, change and write the marks under the mkdir lock (`<file>.lock`, 30 s stale), tmp + rename. */
export async function changeVerdicts(file: string, fn: (f: VerdictFile) => VerdictFile | string): Promise<VerdictFile | string> {
  const lock = `${file}.lock`;
  await mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  for (let i = 0; ; i++) {
    try {
      await mkdir(/*turbopackIgnore: true*/ lock);
      break;
    } catch {
      const age = await stat(/*turbopackIgnore: true*/ lock).then((s) => Date.now() - s.mtimeMs, () => 0);
      if (age > LOCK_STALE_MS) await rmdir(/*turbopackIgnore: true*/ lock).catch(() => {});
      else if (i > 100) return "the marks file is busy; try again in a moment";
      else await new Promise((r) => setTimeout(r, 100));
    }
  }
  try {
    const next = fn(await readVerdicts(file));
    if (typeof next === "string") return next;
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(/*turbopackIgnore: true*/ tmp, `${JSON.stringify(next, null, 1)}\n`, "utf8");
    await rename(/*turbopackIgnore: true*/ tmp, file);
    return next;
  } finally {
    await rmdir(/*turbopackIgnore: true*/ lock).catch(() => {});
  }
}

/** The marks without one (Bring back: a rejected find shows in Finds again). */
export function withoutMark(file: VerdictFile, slug: string, name: string): VerdictFile | string {
  const old = verdictFor({ slug, name }, file.providers);
  if (!old) return "no mark to take back";
  return { ...file, providers: file.providers.filter((p) => p !== old) };
}

export function modelIdsOf(j: unknown): string[] {
  const o = (j && typeof j === "object" ? j : {}) as Record<string, unknown>;
  const list = Array.isArray(j) ? j : Array.isArray(o.data) ? o.data : Array.isArray(o.models) ? o.models : Array.isArray(o.result) ? o.result : [];
  const ids = list.map((m) => {
    if (typeof m === "string") return m;
    const x = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
    return String(x.id ?? x.name ?? x.model ?? "");
  });
  return [...new Set(ids.map((s) => s.trim().replace(/^models\//, "")).filter((s) => s && !/\s/.test(s)))].slice(0, 200);
}

/** Where to ask for the model list: the address without a trailing slash, query or chat path, then with /v1 (unless it
 *  ends so already). */
export function modelBases(endpoint: string): string[] {
  let base = endpoint.trim();
  try {
    const u = new URL(base);
    base = `${u.origin}${u.pathname}`;
  } catch {
    /* kept as given */
  }
  base = base.replace(/\/+$/, "").replace(/\/(chat\/completions|completions|chat|models)$/i, "").replace(/\/+$/, "");
  return /\/v1(beta)?$/.test(base) ? [base] : [base, `${base}/v1`];
}


export function declinedNotes(md: string): Map<string, DeclinedNote> {
  const out = new Map<string, DeclinedNote>();
  for (const part of md.split(/^## /m).slice(1)) {
    const [head, ...rest] = part.split("\n");
    const lines = rest.filter((l) => /^\*\*(Declined|Unusable)\b/.test(l));
    if (!lines.length) continue;
    const k = norm(head);
    if (lines.some((l) => /superseded/i.test(l))) {
      out.delete(k);
      continue;
    }
    const line = lines[0];
    if (/already in the fleet's chain/i.test(line)) continue;
    out.set(k, { reason: line.replace(/^\*\*.*?\*\*\s*/, "").trim().slice(0, 300), at: line.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? "" });
  }
  return out;
}

/** The unmarked finds with their decline from the list, if any. */
export const withDeclined = (rows: FindRow[], md: string): FindRow[] => {
  const notes = declinedNotes(md);
  return rows.map((r) => ({ ...r, declined: notes.get(norm(r.name)) ?? null }));
};

export function withUnusableFinds(file: VerdictFile, rows: FindRow[], slugs: string[], reason: string, now = new Date()): VerdictFile | string {
  const wanted = [...new Set(slugs)];
  if (!wanted.length) return "tick at least one find";
  if (wanted.length > 200) return "too many at once";
  const open = new Map(rows.filter((f) => !f.onFile && !f.declined).map((f) => [f.slug, f]));
  if (wanted.some((s) => !open.has(s))) return "one of those is already marked or has a key on file: reload the page";
  const note = reason.replace(/\s+/g, " ").trim().slice(0, 300);
  const at = now.toISOString().slice(0, 19);
  const added = wanted.map((s): Verdict => {
    const f = open.get(s) as FindRow;
    return { name: f.name, slug: f.slug, kind: f.kind === "tool" ? "tool" : "model", url: "", free: f.free, note, verdict: "rejected", decided_at: at, by: SET_ON_DASHBOARD, public_note: false };
  });
  return { ...file, providers: [...file.providers, ...added] };
}

/** Undo: takes back only a mark set on the Find tab, so an older mark and its reason cannot be lost from here. */
export function withoutFindMark(file: VerdictFile, slug: string, name: string): VerdictFile | string {
  const old = verdictFor({ slug, name }, file.providers);
  if (!old) return "no mark to take back";
  if (!quickMark(old)) return "only a mark set on this tab can be undone here";
  return { ...file, providers: file.providers.filter((p) => p !== old) };
}

export function withNoKeyMark(file: VerdictFile, m: { slug: string; name: string; kind: "model" | "tool" }, keys: Set<string>, reason: string, now = new Date()): VerdictFile | string {
  if (!SLUG.test(m.slug)) return "that key name is not one the keys folder takes";
  if (keys.has(m.slug)) return "this provider has a key on file: mark it on its own row";
  if (verdictFor(m, file.providers)) return "it already has a mark: reload the page";
  const v: Verdict = { name: m.name.replace(/\s+/g, " ").trim().slice(0, 80) || m.slug, slug: m.slug, kind: m.kind, url: "", free: "", note: reason.replace(/\s+/g, " ").trim().slice(0, 300), verdict: "rejected", decided_at: now.toISOString().slice(0, 19), by: SET_ON_DASHBOARD, public_note: false };
  return { ...file, providers: [...file.providers, v] };
}

// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
export { isTextModel, noApiKnown, SET_ON_DASHBOARD, UNUSABLE_REASONS } from "./provider-models.ts";
