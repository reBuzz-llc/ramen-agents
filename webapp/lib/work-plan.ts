import { mkdir, readFile, rename, rmdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BotProfile } from "./bot";
import { BOTS_DIR, byName } from "./bots";
import { workspaceDir } from "./control";
import { dbPath, query, type Row } from "./episodes";
import { readPersona } from "./persona";
import { capabilitiesOf, type Capabilities } from "./capabilities";
import { fillTarget, readTarget } from "./target";
import { localIso, sq } from "./summary";
import { lastEnded, type EndedPlan } from "./work-plan-rows";
import { kindOf, reasonLabel, type Case, type Kind } from "./checks";
import { bucketKeys, GROUP_LEN, spanOf, windowsOf, type RefusalSpan, type Span } from "./time-bars";
import { MAX_GOAL, oneLine, planProblem } from "./plan-limits";


const PLAN_FILE = path.join(BOTS_DIR, "common-data", "work-plan.json");
const CALLS_FILE = path.join(BOTS_DIR, "common-data", "shared-state", "model_calls.json");
// The Validator's findings, keyed by fingerprint ({bot, status, severity, ...}); rewritten atomically each run.
const FLAGS_FILE = path.join(BOTS_DIR, "validator", "workspace", "flags.json");
// Actions that leave something behind for the business; notes and searches are the bot's own working.
const OUTPUT_TYPES = ["lead", "update_lead", "task", "update_task", "package", "publish_package", "provider"];

// Each rule keeps a stable id (r1, r2, ...) so a reworded rule is still the same rule to the Validator's checks.
export type Rule = { id: string; text: string; by?: "ceo" };
export type OwnerPlan = { goal: string; rules: Rule[] };
// Time on a job is WORKING time: the gaps between the bot's own actions, each capped at IDLE_CAP_MIN, so a night with
// the Mac off or the bots paused for a game does not count. Estimates are the bot's own, written with the plan
// (plan.json "estimate_min", per step too) -- absent until the engine writes them.
type PlanStep = {
  text: string;
  done: boolean;
  doneAt: string | null;
  estimateMin: number | null;
  spentMin: number | null;
  activeMin: number | null; // the engine's active minutes on this step, null before it writes them
  actionsEngine: number | null;
};
export type BotPlan = {
  task: string;
  source: string;
  doneWhen: string;
  steps: PlanStep[];
  status: string;
  started: string | null;
  updated: string | null;
  estimateMin: number | null;
  spentMin: number; // working minutes since the plan started (until it ended, when done or stuck)
  actions: number; // the bot's actions in that time
  note: string; // why it ended stuck (the bot's reason, or the engine's overrun note)
  // The engine's own measures (refreshed once a cycle): active minutes (gaps capped at twice the
  // cycle), actions, and active minutes to the first ticked step (null until a step is ticked). Null before it writes them.
  activeMin: number | null;
  actionsEngine: number | null;
  firstStepMin: number | null;
  measured: boolean;
  workedSince: number; // accepted actions after a done or stuck plan ended: the bot moved on, the plan is history
};

const IDLE_CAP_MIN = 5;
export type Score = { outputs: number; refused: number; allowed: number; tokens: number | null; perMillion: number | null };
export type Flags = { errors: number; warns: number };
export type WorkCard = {
  slug: string;
  name: string;
  handle: string;
  plan: BotPlan | null;
  owner: OwnerPlan;
  personaGoal: string;
  selfGoal: string; // the goal the agent set for itself (workspace/self_goal.md), when it keeps one
  flags: Flags; // the Validator's open findings on this agent's outputs
  capabilities: Capabilities; // what it can and cannot do, from its config (the back of its card)
  score: Score;
  stopped: boolean; // the owner's STOP file is there: the page folds these away
  stoppedSince: string | null; // the STOP file's date (YYYY-MM-DD)
  lastPlan: EndedPlan | null; // the newest ended plan (plan-history.jsonl), shown greyed when no plan is in hand
};

type PlanDoc = { version: 1; updatedAt: string | null; bots: Record<string, OwnerPlan> };

const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

function cleanOwner(raw: unknown, previous?: OwnerPlan): OwnerPlan {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const used = new Set<string>();
  const was = new Map((previous?.rules ?? []).map((x) => [x.id, x]));
  let next = Math.max(0, ...[...(previous?.rules ?? []), ...(Array.isArray(r.rules) ? r.rules : [])].map((x) => {
    const m = /^r(\d{1,4})$/.exec(String((x as Rule)?.id ?? ""));
    return m ? Number(m[1]) : 0;
  }));
  const rules: Rule[] = [];
  for (const x of Array.isArray(r.rules) ? r.rules : []) {
    const text = oneLine(typeof x === "string" ? x : (x as Rule)?.text);
    if (!text) continue;
    let id = typeof x === "object" && x && /^[rc]\d{1,4}$/.test(String((x as Rule).id)) ? String((x as Rule).id) : "";
    if (!id || used.has(id)) id = `r${++next}`;
    used.add(id);
    const ceo = typeof x === "object" && x && String((x as Rule).by ?? "").toLowerCase() === "ceo";
    const prior = was.get(id);
    const keep = ceo && (!previous || (prior?.by === "ceo" && prior.text === text));
    rules.push(keep ? { id, text, by: "ceo" } : { id, text });
  }
  return { goal: oneLine(r.goal), rules };
}

async function readOwnerPlans(): Promise<PlanDoc> {
  try {
    const raw = JSON.parse(await readFile(/*turbopackIgnore: true*/ PLAN_FILE, "utf8")) as { updatedAt?: unknown; bots?: unknown };
    const bots: Record<string, OwnerPlan> = {};
    if (raw.bots && typeof raw.bots === "object") for (const [slug, v] of Object.entries(raw.bots)) bots[slug] = cleanOwner(v);
    return { version: 1, updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null, bots };
  } catch {
    return { version: 1, updatedAt: null, bots: {} };
  }
}

/** The engine's lock on work-plan.json ("work-plan.json.lock", mkdir, broken after 30 s): The CEO writes the file too. */
async function withPlanLock<T>(fn: () => Promise<T>): Promise<T> {
  const lock = `${PLAN_FILE}.lock`;
  await mkdir(/*turbopackIgnore: true*/ path.dirname(PLAN_FILE), { recursive: true });
  for (let i = 0; ; i++) {
    try {
      await mkdir(/*turbopackIgnore: true*/ lock);
      break;
    } catch {
      const age = await stat(/*turbopackIgnore: true*/ lock).then((st) => Date.now() - st.mtimeMs, () => 0);
      if (age > 30_000) await rmdir(/*turbopackIgnore: true*/ lock).catch(() => {});
      else if (i > 100) throw new Error("the work plan is locked; try again in a moment");
      else await new Promise((ok) => setTimeout(ok, 100));
    }
  }
  try {
    return await fn();
  } finally {
    await rmdir(/*turbopackIgnore: true*/ lock).catch(() => {});
  }
}

/** Save one bot's goal and rules; the rest of the file is kept. Atomic, with a unique temp name per save, under the lock. */
export function writeOwnerPlan(slug: string, raw: unknown): Promise<OwnerPlan> {
  return withPlanLock(() => writeOwnerPlanLocked(slug, raw));
}

export class PlanLimitError extends Error {}

async function writeOwnerPlanLocked(slug: string, raw: unknown): Promise<OwnerPlan> {
  const doc = await readOwnerPlans();
  const plan = cleanOwner(raw, doc.bots[slug]);
  const problem = planProblem(plan.goal, plan.rules);
  if (problem) throw new PlanLimitError(problem);
  doc.bots[slug] = plan;
  doc.updatedAt = new Date().toISOString();
  await mkdir(path.dirname(PLAN_FILE), { recursive: true });
  const tmp = `${PLAN_FILE}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeFile(/*turbopackIgnore: true*/ tmp, JSON.stringify(doc, null, 1) + "\n", { mode: 0o644 });
  await rename(tmp, PLAN_FILE);
  return plan;
}

const minutes = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null);

/** Accepted actions after a stamp: a bot that kept working after its plan ended has moved on from it. */
async function acceptedSince(bot: BotProfile, after: string): Promise<number> {
  try {
    const rows = await query(await dbPath(bot), `SELECT COUNT(*) AS n FROM actions WHERE ts > ${sq(after)} AND verdict = 'allowed'`);
    return Number(rows[0]?.n ?? 0);
  } catch {
    return 0;
  }
}

/** The bot's action times (ms) between two local ISO stamps. */
async function actionTimes(bot: BotProfile, from: string, to: string): Promise<number[]> {
  try {
    const rows = await query(await dbPath(bot), `SELECT ts FROM actions WHERE ts >= ${sq(from)} AND ts <= ${sq(to)} ORDER BY id`);
    return rows.map((r) => new Date(String(r.ts)).getTime()).filter(Number.isFinite);
  } catch {
    return [];
  }
}

/** Working minutes between two stamps: the sum of gaps between consecutive actions (and from the start to the first),
 * each capped at IDLE_CAP_MIN so time the bot was off, paused or waiting does not count. */
function workMinutes(stamps: number[], from: string, to: string): number {
  const a = new Date(from).getTime();
  const b = new Date(to).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  const cap = IDLE_CAP_MIN * 60000;
  let prev = a;
  let ms = 0;
  for (const t of stamps) {
    if (t <= a || t > b) continue;
    ms += Math.min(t - prev, cap);
    prev = t;
  }
  return Math.round(ms / 60000);
}

/** The checklist the engine keeps for the bot's current job, or null before it writes one. */
async function readBotPlan(bot: BotProfile): Promise<BotPlan | null> {
  try {
    const raw = JSON.parse(await readFile(/*turbopackIgnore: true*/ path.join(await workspaceDir(bot), "plan.json"), "utf8")) as Record<string, unknown>;
    const steps = Array.isArray(raw.steps)
      ? raw.steps
          .slice(0, 20)
          .map((s) => {
            const r = (s ?? {}) as Record<string, unknown>;
            return {
              text: line(r.text, 200),
              done: r.done === true,
              doneAt: typeof r.done_at === "string" ? r.done_at : null,
              estimateMin: minutes(r.estimate_min),
              spentMin: null as number | null,
              engineActual: typeof r.actual_min === "number" ? Math.round(r.actual_min) : null,
              activeMin: minutes(r.active_min),
              actionsEngine: typeof r.actions === "number" ? Math.round(r.actions) : null,
            };
          })
          .filter((s) => s.text)
      : [];
    const status = line(raw.status, 20) || "active";
    const started = typeof raw.started === "string" ? raw.started : null;
    const updated = typeof raw.updated === "string" ? raw.updated : null;
    const end = status === "active" ? localIso(Date.now()) : (updated ?? localIso(Date.now()));
    const stamps = started ? await actionTimes(bot, started, end) : [];
    // Each ticked step owns the working time from the previous tick (or the start) to its own tick; the first open
    // step owns the time since the last tick, while the plan is active.
    let from = started ?? "";
    let openSeen = false;
    for (const st of steps) {
      if (st.done && st.doneAt) {
        st.spentMin = st.engineActual ?? workMinutes(stamps, from, st.doneAt);
        from = st.doneAt;
      } else if (!st.done && !openSeen && status === "active") {
        st.spentMin = workMinutes(stamps, from, end);
        openSeen = true;
      }
    }
    return {
      task: line(raw.task, 240),
      source: line(raw.source, 20),
      doneWhen: line(raw.done_when, 240),
      steps,
      status,
      started,
      updated,
      estimateMin: minutes(raw.estimate_min),
      spentMin: started ? workMinutes(stamps, started, end) : 0,
      actions: stamps.length,
      note: line(raw.note, 300),
      workedSince: status !== "active" && updated ? await acceptedSince(bot, updated) : 0,
      activeMin: minutes(raw.active_min),
      actionsEngine: typeof raw.actions === "number" ? Math.round(raw.actions) : null,
      firstStepMin: minutes(raw.first_step_min),
      measured: typeof raw.active_min === "number",
    };
  } catch {
    return null;
  }
}

/** The newest ended plan: plan-history.jsonl's newest line, else plan.json when it ended and the history has none. */
async function lastPlanOf(bot: BotProfile, plan: BotPlan | null): Promise<EndedPlan | null> {
  const text = await readFile(/*turbopackIgnore: true*/ path.join(await workspaceDir(bot), "plan-history.jsonl"), "utf8").catch(() => "");
  const last = lastEnded(text);
  if (plan && plan.status !== "active" && (!last || (plan.updated ?? "") > (last.ended ?? ""))) {
    return { task: plan.task, status: plan.status, ended: plan.updated, note: plan.note, steps: plan.steps.map((st) => ({ text: st.text, done: st.done })) };
  }
  return last;
}

/** Open Validator findings per bot slug, split by severity. */
async function openFlags(): Promise<Record<string, Flags>> {
  const out: Record<string, Flags> = {};
  try {
    const raw = JSON.parse(await readFile(/*turbopackIgnore: true*/ FLAGS_FILE, "utf8")) as Record<string, { bot?: string; status?: string; severity?: string }>;
    for (const f of Object.values(raw)) {
      if (!f || f.status !== "open" || !f.bot) continue;
      const row = (out[f.bot] ??= { errors: 0, warns: 0 });
      if (f.severity === "error") row.errors++;
      else row.warns++;
    }
  } catch {
    /* no Validator run yet */
  }
  return out;
}

async function selfGoalOf(bot: BotProfile): Promise<string> {
  try {
    return line(await readFile(/*turbopackIgnore: true*/ path.join(await workspaceDir(bot), "self_goal.md"), "utf8"), 400);
  } catch {
    return "";
  }
}

/** Tokens each bot spent today, from the fleet's model-call ledger (keyed by bot name, reset daily). */
async function tokensToday(): Promise<Record<string, number>> {
  try {
    const raw = JSON.parse(await readFile(/*turbopackIgnore: true*/ CALLS_FILE, "utf8")) as { day?: string; by_bot?: Record<string, number> };
    return raw.day === localIso(Date.now()).slice(0, 10) && raw.by_bot ? raw.by_bot : {};
  } catch {
    return {};
  }
}

async function scoreOf(bot: BotProfile, tokens: number | undefined): Promise<Score> {
  const since = `${localIso(Date.now()).slice(0, 10)}T00:00:00`;
  let outputs = 0;
  let refused = 0;
  let allowed = 0;
  try {
    const rows = await query(
      await dbPath(bot),
      `SELECT action_type AS t, verdict = 'allowed' AS ok, COUNT(*) AS n FROM actions WHERE ts >= ${sq(since)} GROUP BY 1, 2`,
    );
    for (const r of rows) {
      const n = Number(r.n) || 0;
      if (Number(r.ok) === 1) {
        allowed += n;
        if (OUTPUT_TYPES.includes(String(r.t))) outputs += n;
      } else refused += n;
    }
  } catch {
    /* no database yet */
  }
  const t = typeof tokens === "number" ? tokens : null;
  return { outputs, refused, allowed, tokens: t, perMillion: t && t > 0 ? Math.round((outputs / t) * 1_000_000 * 10) / 10 : null };
}

export async function workCards(bots: BotProfile[]): Promise<{ cards: WorkCard[]; updatedAt: string | null }> {
  const [doc, tokens, flags, target] = await Promise.all([readOwnerPlans(), tokensToday(), openFlags(), readTarget()]);
  const cards = await Promise.all(
    bots.map(async (bot) => {
      const plan = await readBotPlan(bot);
      const stop = await workspaceDir(bot).then((ws) => stat(/*turbopackIgnore: true*/ path.join(ws, "STOP")).catch(() => null));
      return {
      slug: bot.slug,
      name: bot.name,
      handle: bot.handle,
      plan,
      lastPlan: await lastPlanOf(bot, plan),
      owner: doc.bots[bot.slug] ?? { goal: "", rules: [] },
      // The goal its persona already states (the first sentence of its "## ...goal" section), shown as a hint.
      personaGoal: await readPersona(bot)
        .then((d) => line(fillTarget(d.goals.split(/(?<=[.!?])\s/)[0] ?? "", target), MAX_GOAL))
        .catch(() => ""),
      selfGoal: await selfGoalOf(bot),
      flags: flags[bot.slug] ?? { errors: 0, warns: 0 },
      capabilities: await capabilitiesOf(bot).catch(() => ({ state: "Unknown", can: [], cannot: [] })),
      score: await scoreOf(bot, byName(tokens, bot)),
      stopped: stop !== null,
      stoppedSince: stop ? localIso(stop.mtimeMs).slice(0, 10) : null,
      };
    }),
  );
  return { cards, updatedAt: doc.updatedAt };
}

export type Attention = { ticks: number; finished: string[]; stuck: string[]; needed: boolean };

/** What moved on the agents' checklists since `since` (the owner's last look at the page): the header's red dot. It
 * lights for any job finished or stuck, or for 3+ steps ticked. Plans only, so it stays cheap to poll. */
export async function attentionSince(bots: BotProfile[], since: string): Promise<Attention> {
  const out: Attention = { ticks: 0, finished: [], stuck: [], needed: false };
  for (const bot of bots) {
    const plan = await readBotPlan(bot);
    if (!plan) continue;
    out.ticks += plan.steps.filter((s) => s.doneAt && s.doneAt > since).length;
    if (plan.updated && plan.updated > since) {
      if (plan.status === "done") out.finished.push(bot.name);
      if (plan.status === "stuck") out.stuck.push(bot.name);
    }
  }
  out.needed = out.finished.length + out.stuck.length > 0 || out.ticks >= 3;
  return out;
}

export type PastStep = { text: string; done: boolean; activeMin: number | null; actions: number | null };
/** A finished plan as the engine archived it. The active-time fields come from a later engine; older
 *  lines have none of them, and the page shows "—" for those rather than a guess. */
export type PastJob = {
  slug: string;
  name: string;
  task: string;
  status: string;
  started: string | null;
  ended: string | null;
  note: string;
  steps: PastStep[];
  activeMin: number | null; // minutes of steady work on it (gaps capped at twice the bot's cycle), not hours open
  actions: number | null;
  openMin: number | null; // wall clock, for reference only
  firstStepMin: number | null; // active minutes to the first ticked step
  closedBy: "bot" | "engine" | null;
  closedReason: string;
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null);

export async function pastJobs(bots: BotProfile[], limit = 5000): Promise<PastJob[]> {
  const all: PastJob[] = [];
  for (const bot of bots) {
    let text = "";
    try {
      text = await readFile(/*turbopackIgnore: true*/ path.join(await workspaceDir(bot), "plan-history.jsonl"), "utf8");
    } catch {
      continue;
    }
    for (const raw of text.split("\n")) {
      if (!raw.trim()) continue;
      let r: Record<string, unknown>;
      try {
        r = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        continue; // a torn last line
      }
      const steps = Array.isArray(r.steps)
        ? r.steps.slice(0, 20).map((x) => {
            const st = (x ?? {}) as Record<string, unknown>;
            return { text: line(st.text, 200), done: st.done === true, activeMin: num(st.active_min), actions: num(st.actions) };
          })
        : [];
      all.push({
        slug: bot.slug,
        name: bot.name,
        task: line(r.task, 240),
        status: line(r.status, 20),
        started: typeof r.started === "string" ? r.started : null,
        ended: typeof r.ended === "string" ? r.ended : null,
        note: line(r.note, 300),
        steps,
        activeMin: num(r.active_min),
        actions: num(r.actions),
        openMin: num(r.open_min),
        firstStepMin: num(r.first_step_min),
        closedBy: r.closed_by === "engine" ? "engine" : r.closed_by === "bot" ? "bot" : null,
        closedReason: line(r.closed_reason, 160),
      });
    }
  }
  return all.sort((a, b) => ((a.ended ?? "") < (b.ended ?? "") ? 1 : -1)).slice(0, limit);
}

export type RefusalDay = { day: string; allowed: number; refused: number; fence: number; held: number; failed: number; closed: number };
export type RefusalReason = { reason: string; kind: Kind; n: number; cases: Case[]; raw?: string };
export type RefusalStats = {
  slug: string;
  name: string;
  days: RefusalDay[];
  today: RefusalDay;
  week: RefusalDay;
  /** The seven days before (B1: the ↑/↓ against last week). */
  prevWeek: RefusalDay;
  history: RefusalDay[];
  reasons: RefusalReason[];
  /** The newest action in the bot's table (its source's freshness); null with `error` when the table cannot be read. */
  lastAt: string | null;
  error: string | null;
};

export const HISTORY_DAYS = 30;

const emptyDay = (day: string): RefusalDay => ({ day, allowed: 0, refused: 0, fence: 0, held: 0, failed: 0, closed: 0 });
const addDay = (a: RefusalDay, d: RefusalDay): RefusalDay => ({ day: a.day, allowed: a.allowed + d.allowed, refused: a.refused + d.refused, fence: a.fence + d.fence, held: a.held + d.held, failed: a.failed + d.failed, closed: a.closed + d.closed });

/** Per bot, the last seven days by kind, the top reasons this week (not fence or allowed) in plain words with their three
 *  newest cases, and how fresh its table is. Read-only from each bot's actions table. */
export async function refusalStats(bots: BotProfile[]): Promise<RefusalStats[]> {
  const today = localIso(Date.now()).slice(0, 10);
  const from = localIso(Date.now() - 6 * 86400e3).slice(0, 10);
  const from14 = localIso(Date.now() - 13 * 86400e3).slice(0, 10);
  const fromHistory = localIso(Date.now() - (HISTORY_DAYS - 1) * 86400e3).slice(0, 10);
  const monthAgo = localIso(Date.now() - 30 * 86400e3);
  const out: RefusalStats[] = [];
  for (const bot of bots) {
    let rows: Row[] = [];
    let cases: Row[] = [];
    let lastAt: string | null = null;
    let error: string | null = null;
    try {
      const db = await dbPath(bot);
      // One row per day and distinct verdict text (allowed rows collapse to one per day), classified here.
      [rows, cases] = await Promise.all([
        query(db, `SELECT substr(ts,1,10) AS day, CASE WHEN verdict = 'allowed' THEN '' ELSE substr(verdict,1,200) END AS v, CASE WHEN verdict = 'allowed' THEN '' ELSE action_type END AS t, COUNT(*) AS n FROM actions WHERE ts >= ${sq(fromHistory)} GROUP BY 1, 2, 3`),
        query(
          db,
          `SELECT ts, verdict AS v, action_type AS t, coalesce(json_extract(payload,'$.name'), json_extract(payload,'$.business'), json_extract(payload,'$.lead'), '') AS b, coalesce(json_extract(payload,'$.query'), json_extract(payload,'$.url'), json_extract(payload,'$.field'), json_extract(payload,'$.title'), '') AS w FROM actions WHERE ts >= ${sq(from)} AND verdict != 'allowed' ORDER BY ts DESC LIMIT 600`,
        ).catch(() => [] as Row[]),
      ]);
      const [last] = await query(db, "SELECT max(ts) AS at FROM actions");
      lastAt = last?.at ? String(last.at) : null;
    } catch (err) {
      error = err instanceof Error ? err.message.split("\n")[0].slice(0, 160) : String(err);
    }
    if (!error && (!lastAt || lastAt < monthAgo)) continue; // a retired bot: nothing in a month
    const byDay = new Map<string, RefusalDay>();
    const merged = new Map<string, { kind: Kind; n: number; raw: string }>();
    for (const r of rows) {
      const day = String(r.day);
      const d = byDay.get(day) ?? emptyDay(day);
      const v = String(r.v ?? "");
      const n = Number(r.n);
      const kind = kindOf(v);
      d[kind] += n;
      if (kind !== "allowed" && kind !== "fence" && day >= from) {
        const key = reasonLabel(v, String(r.t ?? ""));
        const m = merged.get(key) ?? { kind, n: 0, raw: v.replace(/^(rejected|failed|held):\s*/i, "").slice(0, 400) };
        m.n += n;
        merged.set(key, m);
      }
      byDay.set(day, d);
    }
    const days: RefusalDay[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = localIso(Date.now() - i * 86400e3).slice(0, 10);
      days.push(byDay.get(d) ?? emptyDay(d));
    }
    const week = days.reduce(addDay, emptyDay("7d"));
    const prevWeek = [...byDay.values()].filter((d) => d.day >= from14 && d.day < from).reduce(addDay, emptyDay("prev"));
    const history: RefusalDay[] = [];
    for (let i = HISTORY_DAYS - 1; i >= 0; i--) {
      const d = localIso(Date.now() - i * 86400e3).slice(0, 10);
      history.push(byDay.get(d) ?? emptyDay(d));
    }
    const top = [...merged.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5);
    const reasons: RefusalReason[] = top.map(([reason, m]) => ({
      reason,
      kind: m.kind,
      n: m.n,
      raw: m.raw,
      cases: cases
        .filter((c) => reasonLabel(String(c.v ?? ""), String(c.t ?? "")) === reason)
        .slice(0, 3)
        .map((c) => ({ ts: String(c.ts), business: String(c.b ?? "").slice(0, 80), tried: `${String(c.t ?? "")}${c.w ? `: ${String(c.w).slice(0, 120)}` : ""}` })),
    }));
    out.push({ slug: bot.slug, name: bot.name, days, today: days.find((d) => d.day === today) ?? emptyDay(today), week, prevWeek, history, reasons, lastAt, error });
  }
  return out;
}

export async function refusalSpans(bots: BotProfile[], by: Span): Promise<RefusalSpan[]> {
  const now = Date.now();
  const keys = bucketKeys(by, now);
  const from = keys[0];
  const casesFrom = windowsOf(by, keys).window[0];
  const monthAgo = localIso(now - 30 * 86400e3);
  const len = GROUP_LEN[by];
  const out: RefusalSpan[] = [];
  // one member after another, as refusalStats reads them
  for (const bot of bots) {
    let rows: Row[] = [];
    let cases: Row[] = [];
    let first: string | null = null;
    let last: string | null = null;
    let error: string | null = null;
    try {
      const db = await dbPath(bot);
      let ends: Row[] = [];
      [rows, cases, ends] = await Promise.all([
        query(db, `SELECT substr(ts,1,${len}) AS k, CASE WHEN verdict = 'allowed' THEN '' ELSE substr(verdict,1,200) END AS v, CASE WHEN verdict = 'allowed' THEN '' ELSE action_type END AS t, COUNT(*) AS n FROM actions WHERE ts >= ${sq(from)} GROUP BY 1, 2, 3`),
        query(
          db,
          `SELECT ts, verdict AS v, action_type AS t, coalesce(json_extract(payload,'$.name'), json_extract(payload,'$.business'), json_extract(payload,'$.lead'), '') AS b, coalesce(json_extract(payload,'$.query'), json_extract(payload,'$.url'), json_extract(payload,'$.field'), json_extract(payload,'$.title'), '') AS w FROM actions WHERE ts >= ${sq(casesFrom)} AND verdict != 'allowed' ORDER BY ts DESC LIMIT 600`,
        ).catch(() => [] as Row[]),
        query(db, "SELECT min(ts) AS first, max(ts) AS last FROM actions"),
      ]);
      first = ends[0]?.first ? String(ends[0].first) : null;
      last = ends[0]?.last ? String(ends[0].last) : null;
    } catch (err) {
      error = err instanceof Error ? err.message.split("\n")[0].slice(0, 160) : String(err);
    }
    if (!error && (!last || last < monthAgo)) continue; // a retired bot: nothing in a month
    out.push(spanOf(bot.slug, by, now, rows, cases, first, error));
  }
  return out;
}
