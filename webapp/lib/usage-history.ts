import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { localDay } from "./local-time.ts";

export const SHARED = path.join(process.env.BOTS_DIR ?? path.join(homedir(), "bots"), "common-data", "shared-state");
export const HISTORY_FILE = "usage-history.json";

export type DayUsage = {
  hosts: Record<string, { calls: number; tokens: number }>;
  bots: Record<string, number>; // tokens
  searches: Record<string, number>; // tavily, langsearch, parallel
  recordedAt: string;
  callers?: Record<string, Record<string, number>>;
  models?: Record<string, number>;
  byModel?: Record<string, Record<string, ModelDay>>;
  outcomes?: Record<string, OutcomeDay>;
  firstAt?: string;
  callersAt?: string;
  byModelAt?: string;
  outcomesAt?: string;
};
export type OutcomeDay = { ok: number; fail: number; empty: number; refused: number; lat: number[] };
export type ModelDay = { calls: number; tokens: number; est: number };
export type UsageHistory = { version: 1; since: string; days: Record<string, DayUsage> };

type ModelCalls = { day?: string; counts?: Record<string, number>; usage?: Record<string, Record<string, number[]>>; by_bot?: Record<string, number>;
  by_caller?: Record<string, Record<string, number>>; lanes?: Record<string, Record<string, number>>;
  by_caller_model?: Record<string, Record<string, { calls?: number; tokens_in?: number; tokens_out?: number; est_calls?: number }>>;
  outcomes?: Record<string, { ok?: number; fail?: number; empty?: number; refused?: number; lat_ms?: number[] }> };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** One day's counters from model_calls.json and the search usage files (each {day: count}), or null when model_calls
 *  has no day. */
export function snapshot(calls: ModelCalls, searches: Record<string, Record<string, number>>, now = new Date()): { day: string; usage: DayUsage } | null {
  const day = calls.day;
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const hosts: DayUsage["hosts"] = {};
  const names = new Set([...Object.keys(calls.counts ?? {}), ...Object.keys(calls.usage ?? {})]);
  for (const host of names) {
    const kinds = Object.values(calls.usage?.[host] ?? {});
    const viaKinds = kinds.reduce((a, v) => a + num(v?.[0]), 0);
    const tokens = kinds.reduce((a, v) => a + num(v?.[1]) + num(v?.[2]), 0);
    hosts[host] = { calls: Math.max(num(calls.counts?.[host]), viaKinds), tokens };
  }
  const bots: Record<string, number> = {};
  for (const [b, t] of Object.entries(calls.by_bot ?? {})) bots[b] = num(t);
  const s: Record<string, number> = {};
  for (const [name, byDay] of Object.entries(searches)) s[name] = num(byDay?.[day]);
  const callers: Record<string, Record<string, number>> = {};
  for (const [host, byBot] of Object.entries(calls.by_caller ?? {})) {
    if (!byBot || typeof byBot !== "object") continue;
    callers[host] = {};
    for (const [b, n] of Object.entries(byBot)) callers[host][b] = num(n);
  }
  const models: Record<string, number> = {};
  for (const lane of Object.values(calls.lanes ?? {})) for (const [m, n] of Object.entries(lane ?? {})) models[m] = (models[m] ?? 0) + num(n);
  const byModel: Record<string, Record<string, ModelDay>> = {};
  for (const [member, perModel] of Object.entries(calls.by_caller_model ?? {})) {
    if (!perModel || typeof perModel !== "object") continue;
    byModel[member] = {};
    for (const [m, v] of Object.entries(perModel)) byModel[member][m] = { calls: num(v?.calls), tokens: num(v?.tokens_in) + num(v?.tokens_out), est: num(v?.est_calls) };
  }
  const outcomes: Record<string, OutcomeDay> = {};
  for (const [m, v] of Object.entries(calls.outcomes ?? {}))
    outcomes[m] = { ok: num(v?.ok), fail: num(v?.fail), empty: num(v?.empty), refused: num(v?.refused), lat: (Array.isArray(v?.lat_ms) ? v.lat_ms : []).map(num).filter((x) => x > 0).slice(-50) };
  const at = now.toISOString();
  return { day, usage: { hosts, bots, searches: s, recordedAt: at, callers, models, ...(Object.keys(byModel).length ? { byModel } : {}), ...(Object.keys(outcomes).length ? { outcomes } : {}),
    firstAt: at, ...(Object.keys(callers).length ? { callersAt: at } : {}), ...(Object.keys(byModel).length ? { byModelAt: at } : {}), ...(Object.keys(outcomes).length ? { outcomesAt: at } : {}) } };
}

/** The day's entry with a new reading: each counter keeps its highest value (a counter never goes down within a day). */
export function mergeDay(old: DayUsage | undefined, next: DayUsage): DayUsage {
  if (!old) return next;
  const hosts = { ...old.hosts };
  for (const [h, v] of Object.entries(next.hosts)) {
    const o = hosts[h] ?? { calls: 0, tokens: 0 };
    hosts[h] = { calls: Math.max(o.calls, v.calls), tokens: Math.max(o.tokens, v.tokens) };
  }
  const max = (a: Record<string, number>, b: Record<string, number>) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) out[k] = Math.max(out[k] ?? 0, v);
    return out;
  };
  const callers: Record<string, Record<string, number>> = { ...(old.callers ?? {}) };
  for (const [h, byBot] of Object.entries(next.callers ?? {})) callers[h] = max(callers[h] ?? {}, byBot);
  let byModel: DayUsage["byModel"] = old.byModel;
  if (next.byModel) {
    byModel = { ...(old.byModel ?? {}) };
    for (const [member, perModel] of Object.entries(next.byModel)) {
      const o = { ...(byModel[member] ?? {}) };
      for (const [m, v] of Object.entries(perModel)) {
        const w = o[m] ?? { calls: 0, tokens: 0, est: 0 };
        o[m] = { calls: Math.max(w.calls, v.calls), tokens: Math.max(w.tokens, v.tokens), est: Math.max(w.est, v.est) };
      }
      byModel[member] = o;
    }
  }
  let outcomes: DayUsage["outcomes"] = old.outcomes;
  if (next.outcomes) {
    outcomes = { ...(old.outcomes ?? {}) };
    for (const [m, v] of Object.entries(next.outcomes)) {
      const w = outcomes[m] ?? { ok: 0, fail: 0, empty: 0, refused: 0, lat: [] };
      outcomes[m] = { ok: Math.max(w.ok, v.ok), fail: Math.max(w.fail, v.fail), empty: Math.max(w.empty, v.empty), refused: Math.max(w.refused, v.refused), lat: v.lat.length ? v.lat : w.lat };
    }
  }
  const first = (a?: string, b?: string) => (a && b ? (a < b ? a : b) : a ?? b);
  const stamps = {
    firstAt: first(old.firstAt, next.firstAt), callersAt: first(old.callersAt, next.callersAt),
    byModelAt: first(old.byModelAt, next.byModelAt), outcomesAt: first(old.outcomesAt, next.outcomesAt),
  };
  return { hosts, bots: max(old.bots, next.bots), searches: max(old.searches, next.searches), recordedAt: next.recordedAt, callers, models: max(old.models ?? {}, next.models ?? {}),
    ...(byModel ? { byModel } : {}), ...(outcomes ? { outcomes } : {}),
    ...Object.fromEntries(Object.entries(stamps).filter(([, v]) => v)) };
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(/*turbopackIgnore: true*/ file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export async function readHistory(dir = SHARED): Promise<UsageHistory> {
  const h = await readJson<Partial<UsageHistory>>(path.join(dir, HISTORY_FILE), {});
  return { version: 1, since: h.since ?? "", days: h.days && typeof h.days === "object" ? h.days : {} };
}

/** Copy today's counters into the history. Answers the day recorded, or null when there was nothing to record. */
export async function recordUsage(dir = SHARED, now = new Date()): Promise<string | null> {
  const [calls, tavily, langsearch, parallel] = await Promise.all([
    readJson<ModelCalls>(path.join(dir, "model_calls.json"), {}),
    readJson<Record<string, number>>(path.join(dir, "tavily-usage.json"), {}),
    readJson<Record<string, number>>(path.join(dir, "langsearch-usage.json"), {}),
    readJson<Record<string, number>>(path.join(dir, "parallel-usage.json"), {}),
  ]);
  const snap = snapshot(calls, { tavily, langsearch, parallel }, now);
  if (!snap) return null;
  const h = await readHistory(dir);
  h.days[snap.day] = mergeDay(h.days[snap.day], snap.usage);
  h.since = Object.keys(h.days).sort()[0] ?? snap.day;
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, HISTORY_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(h, null, 1) + "\n");
  await rename(tmp, file); // whole file or nothing, for a reader in the middle of a write
  return snap.day;
}

let recording = false;
export function startUsageRecorder(everyMs = 10 * 60 * 1000): void {
  const g = globalThis as { __usageRecorder?: boolean };
  if (g.__usageRecorder) return;
  g.__usageRecorder = true;
  const tick = async () => {
    if (recording) return;
    recording = true;
    try {
      await recordUsage();
    } catch {
      /* the next tick tries again */
    } finally {
      recording = false;
    }
  };
  void tick();
  setInterval(() => void tick(), everyMs).unref();
}

// ---- the report ---------------------------------------------------------------------------------------------------

export type Period = "month" | "3months" | "quarter" | "year";
export const PERIODS: { key: Period; label: string }[] = [
  { key: "month", label: "This month" },
  { key: "3months", label: "Last 3 months" },
  { key: "quarter", label: "This quarter" },
  { key: "year", label: "This year" },
];

export type Bucket = { key: string; label: string; from: string; to: string; calls: number; tokens: number; days: number };
export type UsageReport = {
  period: Period;
  label: string;
  from: string;
  to: string;
  since: string; // the first day the history has ("" when none)
  daysInPeriod: number;
  daysRecorded: number;
  totals: { calls: number; tokens: number; searches: Record<string, number>; emailChecks: number };
  hosts: { host: string; calls: number; tokens: number }[];
  bots: { name: string; tokens: number }[];
  buckets: Bucket[];
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;
const short = (day: string) => `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

/** The period's first and last day (today), its title, and its bars: days for a month, weeks (from Monday) for three
 *  months or a quarter, months for a year. */
export function periodRange(period: Period, today: string): { from: string; to: string; label: string; buckets: Omit<Bucket, "calls" | "tokens" | "days">[] } {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  let from: string;
  let label: string;
  if (period === "month") {
    from = iso(y, m, 1);
    label = `${MONTHS[m]} ${y}`;
  } else if (period === "3months") {
    from = iso(y, m - 2, 1);
    label = `${MONTHS[(m + 10) % 12]} to ${MONTHS[m]} ${y}`;
  } else if (period === "quarter") {
    const q = Math.floor(m / 3);
    from = iso(y, q * 3, 1);
    label = `Q${q + 1} ${y}`;
  } else {
    from = iso(y, 0, 1);
    label = String(y);
  }
  const to = today;
  const buckets: Omit<Bucket, "calls" | "tokens" | "days">[] = [];
  if (period === "month") {
    for (let d = from; d <= to; d = addDays(d, 1)) buckets.push({ key: d, label: String(Number(d.slice(8))), from: d, to: d });
  } else if (period === "year") {
    for (let i = 0; i <= m; i++) {
      const a = iso(y, i, 1);
      const b = i === m ? to : iso(y, i + 1, 0);
      buckets.push({ key: a.slice(0, 7), label: MONTHS[i], from: a, to: b });
    }
  } else {
    const dow = (new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday 0
    for (let a = addDays(from, -dow); a <= to; a = addDays(a, 7)) {
      const start = a < from ? from : a;
      const end = addDays(a, 6) > to ? to : addDays(a, 6);
      buckets.push({ key: start, label: short(start), from: start, to: end });
    }
  }
  return { from, to, label, buckets };
}

/** The report for a period, from the history and the email-check cache ({address: {at, by?}}). */
export function usageReport(history: UsageHistory, checks: Record<string, { at?: string; by?: string }>, period: Period, today: string): UsageReport {
  const r = periodRange(period, today);
  const days = Object.entries(history.days).filter(([d]) => d >= r.from && d <= r.to);
  const hosts = new Map<string, { calls: number; tokens: number }>();
  const bots = new Map<string, number>();
  const searches: Record<string, number> = {};
  let calls = 0;
  let tokens = 0;
  const buckets: Bucket[] = r.buckets.map((b) => ({ ...b, calls: 0, tokens: 0, days: 0 }));
  for (const [d, u] of days) {
    let dc = 0;
    let dt = 0;
    for (const [h, v] of Object.entries(u.hosts ?? {})) {
      const o = hosts.get(h) ?? { calls: 0, tokens: 0 };
      hosts.set(h, { calls: o.calls + v.calls, tokens: o.tokens + v.tokens });
      dc += v.calls;
      dt += v.tokens;
    }
    for (const [b, t] of Object.entries(u.bots ?? {})) bots.set(b, (bots.get(b) ?? 0) + t);
    for (const [s, n] of Object.entries(u.searches ?? {})) searches[s] = (searches[s] ?? 0) + n;
    calls += dc;
    tokens += dt;
    const bucket = buckets.find((b) => d >= b.from && d <= b.to);
    if (bucket) {
      bucket.calls += dc;
      bucket.tokens += dt;
      bucket.days += 1;
    }
  }
  const emailChecks = Object.values(checks).filter((c) => {
    const d = (c?.at ?? "").slice(0, 10);
    return d >= r.from && d <= r.to && (!c.by || c.by === "quickemailverification");
  }).length;
  return {
    period,
    label: r.label,
    from: r.from,
    to: r.to,
    since: history.since || (Object.keys(history.days).sort()[0] ?? ""),
    daysInPeriod: daysBetween(r.from, r.to),
    daysRecorded: days.length,
    totals: { calls, tokens, searches, emailChecks },
    hosts: [...hosts].map(([host, v]) => ({ host, ...v })).sort((a, b) => b.tokens - a.tokens || b.calls - a.calls),
    bots: [...bots].map(([name, t]) => ({ name, tokens: t })).sort((a, b) => b.tokens - a.tokens),
    buckets,
  };
}

/** Today in the Mac's own time zone, as model_calls.json dates its day. */
export { localDay };

export async function reportFor(period: Period, dir = SHARED, today = localDay()): Promise<UsageReport> {
  const [history, checks] = await Promise.all([
    readHistory(dir),
    readJson<Record<string, { at?: string; by?: string }>>(path.join(dir, "email-verify.json"), {}),
  ]);
  return usageReport(history, checks, period, today);
}
