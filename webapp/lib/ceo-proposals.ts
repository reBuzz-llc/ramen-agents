import { appendFile, mkdir, readFile, rename, rmdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { localIso } from "./local-time.ts";
// @ts-expect-error TS5097
import { MAX_GOAL, MAX_RULE, MAX_RULES, oneLine, overBy } from "./plan-limits.ts";

export type Change =
  | { kind: "goal"; text: string; before?: string }
  | { kind: "own_goal"; text: string; before: string } // the bot's goal for itself, its line breaks kept
  | { kind: "daily_goal"; number: number; before: number | null }
  | { kind: "add_rule"; text: string }
  | { kind: "drop_rule"; rule_id: string; text: string }
  | { kind: "edit_rule"; rule_id: string; text: string; before: string }
  | { kind: "okr"; objective: string; key_results: string[]; week: string };
export type Proposal = {
  id: string;
  ts: string;
  bot: string;
  change: Change | null; // null: a shape this app does not know; shown, never applied
  reason: string;
  metric: string;
  expected: string;
  status: "open" | "approved" | "declined" | "expired" | "refused";
  refused_reason: string;
  validator_note: string;
  owner_note: string;
  decided_at: string; // for an expired one: its expired_at, so it sorts and ages as a decision
  expired_note: string;
  goal_history: { last_changed: string; changes_7d: number } | null;
};
type Rule = { id: string; text: string; by?: string };
type Plan = { goal: string; rules: Rule[] };
// goals and bots: no path given means such a change is refused, never written to the live files
type Files = { proposals: string; plan: string; applied: string; goals?: string; bots?: string };

const LOCK_STALE_MS = 30_000;
const KEEP_DECIDED_DAYS = 7;
const RULE_ID = /^[rc]\d{1,4}$/;

const BOTS = process.env.BOTS_DIR ?? path.join(process.env.HOME ?? "", "bots");
const FILES: Files = {
  proposals: path.join(BOTS, "common-data", "shared-state", "ceo-proposals.json"),
  plan: path.join(BOTS, "common-data", "work-plan.json"),
  applied: path.join(BOTS, "common-data", "shared-state", "ceo-proposals-applied.jsonl"),
  goals: path.join(BOTS, "common-data", "daily-goals.json"),
  bots: BOTS,
};
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
// a key of daily-goals.json that is the owner's and no member's number (the engine's OWNER_GOAL_KEYS)
const OWNER_GOAL_KEYS = new Set(["outreach-writer-new-drafts"]);

const line = (v: unknown, max = 600) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");


export function weekOf(v: unknown): string {
  const raw = v && typeof v === "object" ? (v as { from?: unknown }).from : v;
  const s = typeof raw === "string" ? raw.trim() : "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00Z`) : null;
  const w = /^(\d{4})-W(\d{2})$/.exec(s);
  let monday: Date | null = null;
  if (d && !isNaN(+d)) monday = new Date(+d - ((d.getUTCDay() + 6) % 7) * 86400e3);
  else if (w) {
    const jan4 = new Date(Date.UTC(+w[1], 0, 4, 12));
    monday = new Date(+jan4 - ((jan4.getUTCDay() + 6) % 7) * 86400e3 + (+w[2] - 1) * 7 * 86400e3);
  }
  return monday ? monday.toISOString().slice(0, 10) : "";
}

export function weekDates(monday: string): string {
  if (!monday) return "";
  const m = new Date(`${monday}T12:00:00Z`), su = new Date(+m + 6 * 86400e3);
  const md = (d: Date) => d.toISOString().slice(5, 10);
  return `Mon ${md(m)} – Sun ${md(su)}`;
}

/** Why an OKR proposal cannot be approved as it stands ("" when it can): three key results, a week. */
export function okrProblem(c: Change | null): string {
  if (c?.kind !== "okr") return "";
  if (c.key_results.length !== 3) return `it needs three key results; it has ${c.key_results.length}`;
  if (!c.week) return "it does not say which week it is for";
  return "";
}

/** Why a proposal cannot be approved as it stands ("" when it can): an OKR's shape, a daily number that is not 1 or more. */
export function changeProblem(c: Change | null): string {
  if (c?.kind === "daily_goal") {
    if (c.number === 0) return "a daily number of 0 stops the member; only you do that, by hand";
    return Number.isInteger(c.number) && c.number > 0 ? "" : "a daily number is a whole number of 1 or more";
  }
  return okrProblem(c);
}

function parseChange(raw: unknown): Change | null {
  const c = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const text = line(c.text);
  if (c.kind === "goal" && text) return { kind: "goal", text, ...(typeof c.before === "string" ? { before: oneLine(c.before) } : {}) };
  if (c.kind === "own_goal" && typeof c.text === "string" && c.text.trim()) return { kind: "own_goal", text: c.text.trim(), before: typeof c.before === "string" ? c.before.trim() : "" };
  if (c.kind === "daily_goal" && typeof c.number === "number") return { kind: "daily_goal", number: c.number, before: typeof c.before === "number" ? c.before : null };
  if (c.kind === "add_rule" && text) return { kind: "add_rule", text };
  if (c.kind === "drop_rule" && RULE_ID.test(String(c.rule_id))) return { kind: "drop_rule", rule_id: String(c.rule_id), text };
  if (c.kind === "edit_rule" && RULE_ID.test(String(c.rule_id)) && text) return { kind: "edit_rule", rule_id: String(c.rule_id), text, before: line(c.before) };
  if (c.kind === "okr" && line(c.objective)) {
    const krs = (Array.isArray(c.key_results) ? c.key_results : []).map((k) => line(k, 240)).filter(Boolean).slice(0, 5);
    return { kind: "okr", objective: line(c.objective, 300), key_results: krs, week: weekOf(c.week) };
  }
  return null;
}

function historyOf(raw: unknown): Proposal["goal_history"] {
  const h = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!h || typeof h.changes_7d !== "number" || !Number.isFinite(h.changes_7d)) return null;
  return { last_changed: line(h.last_changed, 40), changes_7d: h.changes_7d };
}

export function historyWords(h: Proposal["goal_history"]): string {
  if (!h) return "";
  const last = h.last_changed ? `Goal last changed ${h.last_changed.replace("T", " ").slice(5, 16)}` : "No goal change on record";
  return `${last} · ${h.changes_7d} ${h.changes_7d === 1 ? "change" : "changes"} in 7 days`;
}

function parseOne(raw: unknown): Proposal | null {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!r || typeof r.id !== "string" || !r.id || typeof r.bot !== "string" || !r.bot) return null;
  if (r.change && typeof r.change === "object" && (r.change as Record<string, unknown>).kind === "roster") return null;
  // an approved OKR the Validator has written to okr-week.md is "applied": still the owner's approval here
  const okrApplied = r.status === "applied" && !!r.change && typeof r.change === "object" && (r.change as Record<string, unknown>).kind === "okr";
  const st = okrApplied ? "approved" : r.status;
  if (st !== undefined && st !== "open" && st !== "approved" && st !== "declined" && st !== "expired" && st !== "refused") return null;
  const status = st === "approved" || st === "declined" || st === "expired" || st === "refused" ? st : "open";
  return {
    id: r.id,
    ts: line(r.ts, 40),
    bot: r.bot,
    change: parseChange(r.change),
    reason: line(r.reason),
    metric: line(r.metric),
    expected: line(r.expected),
    status,
    validator_note: line(r.validator_note),
    owner_note: line(r.owner_note),
    decided_at: line(status === "expired" ? r.expired_at : r.decided_at, 40),
    expired_note: status === "expired" ? line(r.expired_note) : "",
    refused_reason: status === "refused" ? line(r.refused_reason, 300) : "",
    goal_history: historyOf(r.goal_history),
  };
}

/** The proposals in the file's text, oldest first; malformed records are skipped. */
export function parseProposals(text: string): Proposal[] {
  try {
    const doc = JSON.parse(text) as { proposals?: unknown };
    return Array.isArray(doc.proposals) ? doc.proposals.map(parseOne).filter((p): p is Proposal => p !== null) : [];
  } catch {
    return [];
  }
}

type Board = { open: Proposal[]; decided: Proposal[] };

/** Open proposals oldest first; decided ones from the last 7 days, newest decision first. */
export function board(list: Proposal[], now: number): Board {
  const since = localIso(now - KEEP_DECIDED_DAYS * 86400e3);
  return {
    open: list.filter((p) => p.status === "open"),
    decided: list.filter((p) => p.status !== "open" && p.decided_at >= since).sort((a, b) => (a.decided_at < b.decided_at ? 1 : -1)),
  };
}

export async function readBoard(files: Files = FILES, now = Date.now()): Promise<Board> {
  return board(await readFile(/*turbopackIgnore: true*/ files.proposals, "utf8").then(parseProposals, () => []), now);
}

export function describe(c: Change | null): string {
  if (!c) return "a change this dashboard cannot read";
  if (c.kind === "goal") return `New goal: ${c.text}`;
  if (c.kind === "own_goal") return `New goal for itself: ${oneLine(c.text)}`;
  if (c.kind === "daily_goal") return `Daily number: ${c.before ?? "none"} → ${c.number}`;
  if (c.kind === "add_rule") return `Add rule: ${c.text}`;
  if (c.kind === "edit_rule") return `Reword rule ${c.rule_id}: ${c.text}`;
  if (c.kind === "okr") return `This week's objective: ${c.objective}`;
  return `Drop rule ${c.rule_id}${c.text ? `: ${c.text}` : ""}`;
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
      else if (i > 100) throw new Error(`${path.basename(file)} is locked; try again in a moment`);
      else await new Promise((r) => setTimeout(r, 100));
    }
  }
  try {
    return await fn();
  } finally {
    await rmdir(/*turbopackIgnore: true*/ lock).catch(() => {});
  }
}

async function writeAtomic(file: string, text: string): Promise<void> {
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(/*turbopackIgnore: true*/ tmp, text, { mode: 0o644 });
  await rename(tmp, file);
}

function planOf(raw: unknown): Plan {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rules: Rule[] = [];
  for (const x of Array.isArray(r.rules) ? r.rules : []) {
    const text = oneLine(typeof x === "string" ? x : (x as Rule)?.text);
    const id = typeof x === "object" && x && RULE_ID.test(String((x as Rule).id)) ? String((x as Rule).id) : "";
    const raw = typeof x === "object" && x ? line((x as Rule).by, 40) : "";
    const by = raw ? { by: raw.toLowerCase() === "ceo" ? "ceo" : raw } : {};
    if (text && id) rules.push({ id, text, ...by });
  }
  return { goal: oneLine(r.goal), rules };
}

export function changeOver(c: Change | null): string {
  if (!c || !("text" in c) || typeof c.text !== "string") return "";
  if (c.kind === "goal") return overBy(c.text, MAX_GOAL) ? `the goal is ${overBy(c.text, MAX_GOAL)}` : "";
  if (c.kind === "add_rule" || c.kind === "edit_rule") return overBy(c.text, MAX_RULE) ? `the rule is ${overBy(c.text, MAX_RULE)}` : "";
  return "";
}

const changedSince = (now: unknown) => `changed since it was proposed (now: ${now === "" || now === undefined || now === null ? "none" : now}): decline it, or change it by hand`;

/** The bot's plan after the change, or the reason it cannot be applied. */
function applyChange(before: Plan, c: Change | null): Plan | string {
  if (!c) return "this dashboard does not know how to apply that change";
  if (c.kind === "okr") return before; // nothing in the work plan: the engine writes okr-week.md
  if (changeOver(c)) return changeOver(c); // never cut; decide() marks it refused
  if (c.kind === "own_goal" || c.kind === "daily_goal") return "that change is not one to the work plan"; // applyGoal's
  if (c.kind === "goal") {
    if (c.before !== undefined && before.goal !== c.before && before.goal !== oneLine(c.text)) return changedSince(before.goal);
    return { goal: oneLine(c.text), rules: before.rules };
  }
  if (c.kind === "add_rule") {
    if (before.rules.length >= MAX_RULES) return `this bot already has ${MAX_RULES} rules; drop one first`;
    const next = Math.max(0, ...before.rules.filter((r) => r.id.startsWith("r")).map((r) => Number(r.id.slice(1)))) + 1;
    return { goal: before.goal, rules: [...before.rules, { id: `r${next}`, text: oneLine(c.text) }] };
  }
  const rule = before.rules.find((r) => r.id === c.rule_id);
  if (!rule) return `rule ${c.rule_id} is no longer in this bot's work plan`;
  if (c.kind === "edit_rule") {
    if (oneLine(c.before) !== rule.text) return "changed since: approve it by hand";
    return { goal: before.goal, rules: before.rules.map((r) => (r === rule ? { ...r, text: oneLine(c.text) } : r)) };
  }
  if (c.text && oneLine(c.text).toLowerCase() !== rule.text.toLowerCase()) return `rule ${c.rule_id} was reworded since (now: "${rule.text}")`;
  return { goal: before.goal, rules: before.rules.filter((r) => r !== rule) };
}

type Applied = { field: string; before: unknown; after: unknown };

/** Write an approved own goal or daily number over the value the owner saw; the log line's fields, or why not. */
async function applyGoal(bot: string, c: Extract<Change, { kind: "own_goal" | "daily_goal" }>, files: Files): Promise<Applied | string> {
  if (!SLUG.test(bot)) return `"${bot}" is not a member this dashboard knows`;
  if (c.kind === "own_goal") {
    if (!files.bots) return "there is no members' folder to write in";
    const dir = path.join(files.bots, bot, "workspace");
    const file = path.join(dir, "self_goal.md");
    if (!(await stat(/*turbopackIgnore: true*/ dir).then((s) => s.isDirectory(), () => false))) return `${bot} has no workspace to write its goal in`;
    let live = "";
    try {
      live = await readFile(/*turbopackIgnore: true*/ file, "utf8");
    } catch (err) {
      // no goal of its own yet is an empty one; a file that cannot be read is not
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") return `${bot}'s self_goal.md could not be read`;
    }
    if (oneLine(live) !== oneLine(c.before) && oneLine(live) !== oneLine(c.text)) return changedSince(oneLine(live));
    await writeAtomic(file, c.text + "\n");
    return { field: "self_goal.md", before: live.trim(), after: c.text };
  }
  const problem = changeProblem(c);
  if (problem) return problem;
  if (OWNER_GOAL_KEYS.has(bot)) return `${bot} in daily-goals.json is the owner's number`;
  const goals = files.goals;
  if (!goals) return "there is no daily-goals.json to write";
  return withLock(goals, async () => {
    let text: string;
    let doc: Record<string, unknown>;
    try {
      text = await readFile(/*turbopackIgnore: true*/ goals, "utf8");
      doc = JSON.parse(text);
    } catch {
      return "daily-goals.json could not be read";
    }
    const live = doc[bot];
    if (typeof live !== "number") return `${bot} has no daily number in daily-goals.json to change`;
    if (live !== c.before && live !== c.number) return changedSince(live);
    doc[bot] = c.number;
    await writeAtomic(goals, JSON.stringify(doc, null, 2) + "\n");
    return { field: `daily-goals.json ${bot}`, before: live, after: c.number };
  });
}

type Decision = { ok: true; proposal: Proposal } | { ok: false; error: string };

/** Approve (apply to the work plan, log it) or decline one open proposal, with the owner's optional one-line note. */
export async function decide(id: string, approve: boolean, note: string, files: Files = FILES, now = Date.now()): Promise<Decision> {
  return withLock(files.proposals, async () => {
    let doc: { proposals?: unknown[] } & Record<string, unknown>;
    try {
      doc = JSON.parse(await readFile(/*turbopackIgnore: true*/ files.proposals, "utf8"));
    } catch {
      return { ok: false, error: "the proposals file could not be read" };
    }
    const raws = Array.isArray(doc.proposals) ? doc.proposals : [];
    const at = raws.findIndex((r) => (r as { id?: unknown })?.id === id);
    const p = at >= 0 ? parseOne(raws[at]) : null;
    if (!p) return { ok: false, error: "no such proposal" };
    if (p.status !== "open") return { ok: false, error: `already ${p.status}` };
    const ts = localIso(now);
    if (approve && p.change?.kind === "okr") {
      // nothing to apply here: the engine writes okr-week.md from the approved proposal
      const why = okrProblem(p.change);
      if (why) return { ok: false, error: why };
    } else if (approve && (p.change?.kind === "own_goal" || p.change?.kind === "daily_goal")) {
      const done = await applyGoal(p.bot, p.change, files);
      if (typeof done === "string") return { ok: false, error: done };
      await appendFile(/*turbopackIgnore: true*/ files.applied, JSON.stringify({ id, bot: p.bot, ...done, ts }) + "\n");
    } else if (approve) {
      const over = changeOver(p.change);
      if (over) {
        const rec: Record<string, unknown> = { ...(raws[at] as Record<string, unknown>), status: "refused", refused_reason: `too long: ${over}`, decided_at: ts, decided_by: "owner" };
        raws[at] = rec;
        doc.proposals = raws;
        await writeAtomic(files.proposals, JSON.stringify(doc, null, 1) + "\n");
        return { ok: false, error: `Not applied: ${over}. The CEO sees it as refused.` };
      }
      // read and written under the plan's own lock (1107c), as the engine, the work plan's save and Undo do
      const failed = await withLock(files.plan, async () => {
        let plan: { bots?: Record<string, unknown> } & Record<string, unknown>;
        try {
          plan = JSON.parse(await readFile(/*turbopackIgnore: true*/ files.plan, "utf8"));
        } catch {
          plan = { version: 1, updatedAt: null, bots: {} };
        }
        const bots = plan.bots && typeof plan.bots === "object" ? plan.bots : (plan.bots = {});
        const before = planOf(bots[p.bot]);
        const after = applyChange(before, p.change);
        if (typeof after === "string") return after;
        bots[p.bot] = after;
        plan.updatedAt = new Date(now).toISOString();
        await writeAtomic(files.plan, JSON.stringify(plan, null, 1) + "\n");
        await appendFile(/*turbopackIgnore: true*/ files.applied, JSON.stringify({ id, bot: p.bot, before, after, ts }) + "\n");
        return "";
      });
      if (failed) return { ok: false, error: failed };
    }
    const rec: Record<string, unknown> = { ...(raws[at] as Record<string, unknown>), status: approve ? "approved" : "declined", decided_at: ts, decided_by: "owner" };
    const n = line(note, 300);
    if (n) rec.owner_note = n;
    raws[at] = rec;
    doc.proposals = raws;
    await writeAtomic(files.proposals, JSON.stringify(doc, null, 1) + "\n");
    return { ok: true, proposal: parseOne(rec)! };
  });
}
