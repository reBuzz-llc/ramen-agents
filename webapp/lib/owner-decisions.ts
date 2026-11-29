import { appendFile, mkdir, readFile, rename, rmdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { localIso } from "./local-time.ts";
// @ts-expect-error TS5097 -- as above
import { REJECTED } from "./decision-outcomes.ts";
// @ts-expect-error TS5097 -- as above
import { againOf, type Earlier } from "./decision-again.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { closesItself, noticeDetails } from "./ext-notice-kinds.ts";

export type Decision = {
  id: string;
  since: string;
  text: string;
  options: string[];
  link: { label: string; href: string } | null;
  status: "open" | "done" | "later" | "decided" | "replaced";
  choice: string;
  note: string;
  decided_at: string;
  wake: string;
  kind: string;
  sample: { id: string; business: string; version: number } | null;
  ask: string;
  turn: { n: number; of: number; at: string; nextAt: string } | null;
  answered: { note: string; at: string; actsFrom: string } | null;
  /** A help notice: why, the last refusals (at most 3) and the path of the page that was refused; the owner answers
   *  Done or Later. */
  help: { why: string; refusals: string[]; page: string } | null;
  raisedAt: string;
  template: TemplateInfo | null;
  recommended: string;
  why: string;
  outcome: string;
  from: string;
  /** Whether Done is offered (not on a template item: Done there would answer nothing the Validator reads). */
  done: boolean;
  earlier: Earlier[];
  byRule: boolean;
  undoUntil: string;
  undoneAt: string;
  revertedAt: string;
  replaces: { id: string; text: string };
};
export type TemplateInfo = { channel: string; group: string; lead: string; by: string; count: number; before: string; text: string; rules: { rule: string; detail: string }[]; uplifted: { at: string; by: string } | null;
  peek: string };
/** A template item's answers: the two the Validator acts on. */
export const TEMPLATE_OPTIONS = ["Approve", "Decline"];
export type Answer = { kind: "choose"; choice: string } | { kind: "done" } | { kind: "later" } | { kind: "reply" } | { kind: "reject" } | { kind: "note" };
/** A site-focus answer's length: a sentence or a short paragraph. */
export const REPLY_MAX = 1000;
type Files = { items: string; log: string };

const LOCK_STALE_MS = 30_000;
const LATER_DAYS = 3;
const SHOW_DECIDED_DAYS = 30;
const SHARED = path.join(process.env.BOTS_DIR ?? path.join(process.env.HOME ?? "", "bots"), "common-data", "shared-state");
const FILES: Files = { items: path.join(SHARED, "owner-decisions.json"), log: path.join(SHARED, "owner-decisions-log.jsonl") };

const line = (v: unknown, max = 1000) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** A message's text with its line breaks kept (a template's draft or its new text). */
const para = (v: unknown, max = 6000) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim().slice(0, max) : "");
export const channelWord = (c: string) => (c === "whatsapp" ? "WhatsApp" : c);

function templateOf(r: Record<string, unknown>): TemplateInfo {
  const t = r.template && typeof r.template === "object" ? (r.template as Record<string, unknown>) : {};
  const rules = Array.isArray(t.failed_rules)
    ? t.failed_rules.map((x) => (x && typeof x === "object" ? x as Record<string, unknown> : {})).map((x) => ({ rule: line(x.rule, 20), detail: line(x.detail, 300) })).filter((x) => x.rule)
    : [];
  return { channel: line(t.channel, 20), group: line(t.group, 120), lead: line(t.lead_name, 120), by: line(t.edited_by, 80), count: Math.max(0, Math.floor(Number(t.count) || 0)),
    before: para(t.before), text: para(t.template) || para(t.after), rules,
    uplifted: line(t.uplifted_at, 40) ? { at: line(t.uplifted_at, 40), by: line(t.uplifted_by, 80) } : null,
    peek: line(t.status, 20) };
}

function withChannel(text: string, channel: string): string {
  const w = channelWord(channel);
  if (!w || new RegExp(`\\b${w}\\b`, "i").test(text)) return text;
  return /^New template from /.test(text) ? text.replace(/^New template from /, `New ${w} template from `) : `${w}: ${text}`;
}


const turnOf = (v: unknown): Decision["turn"] => {
  const t = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  if (!t || !line(t.at, 40)) return null;
  return { n: Math.max(0, Math.floor(Number(t.n) || 0)), of: Math.max(0, Math.floor(Number(t.of) || 0)), at: line(t.at, 40), nextAt: line(t.next_at, 40) };
};
const answeredOf = (v: unknown): Decision["answered"] => {
  const a = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  if (!a || !line(a.note, 400) || !line(a.at, 40)) return null;
  return { note: line(a.note, 400), at: line(a.at, 40), actsFrom: line(a.acts_from, 40) };
};


const earlierOf = (v: unknown): Earlier[] =>
  Array.isArray(v)
    ? v.map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {})).filter((x) => line(x.replaced_at, 40))
        .map((x) => ({ status: line(x.status, 20), choice: line(x.choice, 120), note: line(x.note, REPLY_MAX), decided_at: line(x.decided_at, 40), replaced_at: line(x.replaced_at, 40) }))
    : [];

function parseOne(raw: unknown): Decision | null {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const text = r ? line(r.text) || line(r.title) : "";
  if (!r || typeof r.id !== "string" || !r.id || !text) return null;
  const l = r.link && typeof r.link === "object" ? (r.link as Record<string, unknown>) : null;
  const focus = line(r.kind, 40) === "site-focus";
  const status = r.status === "done" || r.status === "later" || r.status === "decided" || r.status === "replaced" ? r.status : r.status === "closed" ? "done" : r.status === "answered" && !focus ? "decided" : "open";
  const sm = r.sample && typeof r.sample === "object" ? (r.sample as Record<string, unknown>) : null;
  const sampleId = sm && typeof sm.id === "string" && /^[0-9a-f-]{36}$/i.test(sm.id) ? sm.id : "";
  const template = line(r.kind, 40) === "template" ? templateOf(r) : null;
  const options = Array.isArray(r.options) ? r.options.map((o) => line(o, 120)).filter(Boolean) : [];
  return {
    id: r.id,
    since: line(r.since, 40) || line(r.ts, 10) || line(r.at, 10),
    text: template ? withChannel(text, template.channel) : text,
    options: template && !options.length ? TEMPLATE_OPTIONS : options,
    link: l && line(l.href, 300) ? { label: line(l.label, 80) || "Open", href: line(l.href, 300) } : null,
    status,
    choice: line(r.choice, 120) || line(r.answer, 120),
    note: line(r.note, REPLY_MAX),
    decided_at: line(r.decided_at, 40) || line(r.answered_at, 40),
    wake: line(r.wake, 40),
    kind: line(r.kind, 40),
    sample: sampleId ? { id: sampleId, business: line(sm!.business, 120), version: Math.max(0, Math.floor(Number(sm!.version) || 0)) } : null,
    ask: line(r.ask, 200),
    turn: turnOf(r.turn),
    answered: answeredOf(r.answered),
    help: noticeDetails(r), // a notice's details (lib/ext-notice-kinds.ts)
    raisedAt: line(r.at, 40) || line(r.since, 40),
    recommended: options.includes(line(r.recommended, 120)) ? line(r.recommended, 120) : "",
    why: line(r.why, 400),
    outcome: line(r.outcome, 200),
    from: line(r.from, 40),
    template,
    done: !template,
    earlier: earlierOf(r.earlier),
    byRule: template !== null && r.by_rule === true,
    undoUntil: line(r.undo_until, 40),
    undoneAt: line(r.undone_at, 40),
    revertedAt: line(r.reverted_at, 40),
    replaces: { id: line((r.replaces as Record<string, unknown> | undefined)?.id, 80), text: line((r.replaces as Record<string, unknown> | undefined)?.text, 120) },
  };
}

/** Every item the file holds, in its order; a malformed item is left out (and kept in the file). */
export function parseItems(text: string): Decision[] {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return [];
  }
  const items = doc && typeof doc === "object" ? (doc as { items?: unknown }).items : null;
  return Array.isArray(items) ? items.map(parseOne).filter((d): d is Decision => d !== null) : [];
}

/** What the box shows: the open items (a "later" one again once its wake time has come), and the items decided or
 *  done in the last 30 days, newest first. */
export function partition(items: Decision[], now: number): { open: Decision[]; decided: Decision[] } {
  const stamp = localIso(now);
  const since = localIso(now - SHOW_DECIDED_DAYS * 86400e3);
  const shown = items.filter((d) => d.status === "open" || (d.status === "later" && (!d.wake || d.wake <= stamp)));
  const focus = shown.filter((d) => d.kind === "site-focus").sort((a, b) => b.since.localeCompare(a.since))[0];
  const open = shown.filter((d) => d.kind !== "site-focus" || d === focus);
  const decided = items
    .filter((d) => (d.status === "decided" || d.status === "done") && d.decided_at >= since)
    .sort((a, b) => b.decided_at.localeCompare(a.decided_at));
  return { open, decided };
}

async function withLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const lock = `${file}.lock`;
  await mkdir(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  for (let i = 0; ; i++) {
    try {
      await mkdir(/*turbopackIgnore: true*/ lock);
      break;
    } catch {
      const age = await stat(/*turbopackIgnore: true*/ lock).then((s) => Date.now() - s.mtimeMs, () => 0);
      if (age > LOCK_STALE_MS) await rmdir(/*turbopackIgnore: true*/ lock).catch(() => {});
      else if (i > 100) throw new Error("the decisions file is locked; try again in a moment");
      else await new Promise((r) => setTimeout(r, 100));
    }
  }
  try {
    return await fn();
  } finally {
    await rmdir(/*turbopackIgnore: true*/ lock).catch(() => {});
  }
}

/** Answer one item: choose one of its options, Done, or Later (three days). Sets status, choice, note, decided_at (and
 *  wake for Later) in the file under the lock, then appends the record to the log. */
export async function decide(id: string, answer: Answer, note: string, opts: { files?: Files; now?: number; again?: boolean } = {}): Promise<{ ok: true; item: Decision } | { ok: false; error: string }> {
  const files = opts.files ?? FILES;
  const now = opts.now ?? Date.now();
  return withLock(files.items, async () => {
    const text = await readFile(/*turbopackIgnore: true*/ files.items, "utf8").catch(() => "");
    let doc: { items?: unknown[] } & Record<string, unknown>;
    try {
      doc = JSON.parse(text) as typeof doc;
    } catch {
      return { ok: false as const, error: "the decisions file is missing or not JSON" };
    }
    const raw = Array.isArray(doc.items) ? doc.items : [];
    const at = raw.findIndex((r) => r && typeof r === "object" && (r as { id?: unknown }).id === id);
    const item = at < 0 ? null : parseOne(raw[at]);
    if (!item) return { ok: false as const, error: "no such decision" };
    if (item.status === "replaced") return { ok: false as const, error: "a newer question replaced this one: reload" };
    const answered = item.status === "decided" || item.status === "done";
    if (answered && !opts.again) return { ok: false as const, error: "already answered" };
    const again = answered ? againOf(item, now) : null;
    if (opts.again && !answered) return { ok: false as const, error: "not answered yet: answer it in the open list" };
    if (again && again.kind !== "on") return { ok: false as const, error: again.kind === "off" ? again.why : "this item cannot be answered again" };
    if (again && (answer.kind === "later" || answer.kind === "reply" || answer.kind === "done")) return { ok: false as const, error: "answer it with one of its answers" };
    if (again && answer.kind === "choose" && answer.choice === item.choice) return { ok: false as const, error: "that is the answer you already gave" };
    if (again && answer.kind === "reject" && item.choice === REJECTED) return { ok: false as const, error: "that is the answer you already gave" };
    const rec = raw[at] as Record<string, unknown>;
    const stamp = localIso(now);
    const replaces: Earlier | null = answered ? { status: item.status, choice: item.choice, note: item.note, decided_at: item.decided_at, replaced_at: stamp } : null;
    if (answer.kind === "choose") {
      if (!item.options.includes(answer.choice)) return { ok: false as const, error: "not one of its options" };
      Object.assign(rec, { status: "decided", choice: answer.choice });
    } else if (answer.kind === "reply") {
      if (item.kind !== "site-focus") return { ok: false as const, error: "this item takes one of its options" };
      if (!line(note, REPLY_MAX)) return { ok: false as const, error: "say what it should work on next" };
      Object.assign(rec, { status: "decided", choice: "" });
    } else if (answer.kind === "reject") {
      if (!item.recommended) return { ok: false as const, error: "this item has no proposal to reject" };
      Object.assign(rec, { status: "decided", choice: REJECTED });
    } else if (answer.kind === "note") {
      if (!item.options.length || item.recommended) return { ok: false as const, error: "this item takes one of its answers" };
      if (!line(note, 300)) return { ok: false as const, error: "say your answer in the note" };
      Object.assign(rec, { status: "decided", choice: "" });
    } else if (answer.kind === "done") {
      if (!item.done) return { ok: false as const, error: "answer Approve or Decline: Done does not reach the Validator" };
      Object.assign(rec, { status: "done", choice: "" });
    }
    else Object.assign(rec, { status: "later", choice: "", wake: localIso(now + LATER_DAYS * 86400e3) });
    if (answer.kind !== "later") delete rec.wake;
    Object.assign(rec, { note: line(note, item.kind === "site-focus" ? REPLY_MAX : 300), decided_at: stamp });
    if (replaces) {
      if (item.byRule) {
        if (answer.kind === "choose" && answer.choice === "Approve") delete rec.undone_at;
        else rec.undone_at = stamp;
      }
      rec.earlier = [...(Array.isArray(rec.earlier) ? rec.earlier : []), replaces];
      if ("answer" in rec) rec.answer = rec.choice;
      if ("answered_at" in rec) rec.answered_at = stamp;
    }
    const tmp = `${files.items}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(/*turbopackIgnore: true*/ tmp, JSON.stringify(doc, null, 1) + "\n", { mode: 0o644 });
    await rename(tmp, files.items);
    const out = parseOne(rec)!;
    const log = { id: out.id, status: out.status, choice: out.choice, note: out.note, decided_at: out.decided_at, ...(out.wake ? { wake: out.wake } : {}), text: out.text,
      ...(out.kind ? { kind: out.kind } : {}), ...(out.sample ? { sample_id: out.sample.id } : {}),
      ...(replaces ? { replaces: { status: replaces.status, choice: replaces.choice, note: replaces.note, decided_at: replaces.decided_at } } : {}) };
    await appendFile(/*turbopackIgnore: true*/ files.log, JSON.stringify(log) + "\n");
    return { ok: true as const, item: out };
  });
}

/** Close notices that are no longer true, by themselves (lib/ext-notices.ts settleNotices finds them). Only an item still
 *  open and of a kind that closes itself (lib/ext-notice-kinds.ts) is closed: status done, its note says why, closed_by "dashboard", and the log gets the record as for an answer. The
 *  ids closed. The engine opens a new item if the site needs help again. */
export async function closeNotices(closes: { id: string; why: string }[], opts: { files?: Files; now?: number } = {}): Promise<string[]> {
  if (!closes.length) return [];
  const files = opts.files ?? FILES;
  const stamp = localIso(opts.now ?? Date.now());
  return withLock(files.items, async () => {
    const text = await readFile(/*turbopackIgnore: true*/ files.items, "utf8").catch(() => "");
    let doc: { items?: unknown[] } & Record<string, unknown>;
    try {
      doc = JSON.parse(text) as typeof doc;
    } catch {
      return [];
    }
    const raw = Array.isArray(doc.items) ? doc.items : [];
    const done: Decision[] = [];
    for (const c of closes) {
      const rec = raw.find((r) => r && typeof r === "object" && (r as { id?: unknown }).id === c.id) as Record<string, unknown> | undefined;
      const item = rec ? parseOne(rec) : null;
      if (!rec || !item || !closesItself(item.kind) || item.status !== "open") continue;
      Object.assign(rec, { status: "done", choice: "", note: line(`Closed by itself: ${c.why}`, 300), decided_at: stamp, closed_by: "dashboard" });
      delete rec.wake;
      done.push(parseOne(rec)!);
    }
    if (!done.length) return [];
    const tmp = `${files.items}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(/*turbopackIgnore: true*/ tmp, JSON.stringify(doc, null, 1) + "\n", { mode: 0o644 });
    await rename(tmp, files.items);
    const log = done.map((d) => JSON.stringify({ id: d.id, status: d.status, choice: "", note: d.note, decided_at: d.decided_at, text: d.text, kind: d.kind, by: "dashboard" })).join("\n");
    await appendFile(/*turbopackIgnore: true*/ files.log, log + "\n");
    return done.map((d) => d.id);
  });
}

/** One item as the file holds it now (the reply route checks it before writing to Peek). */
export async function findDecision(id: string, files: Files = FILES): Promise<Decision | null> {
  const text = await readFile(/*turbopackIgnore: true*/ files.items, "utf8").catch(() => "");
  return parseItems(text).find((d) => d.id === id) ?? null;
}

/** The box's lists, read fresh (an answer shows at once). */
export async function ownerDecisions(now = Date.now()): Promise<{ open: Decision[]; decided: Decision[] }> {
  const text = await readFile(/*turbopackIgnore: true*/ FILES.items, "utf8").catch(() => "");
  return partition(parseItems(text), now);
}
