// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { jobMatches, reasonWords, type PastFilter } from "./past-board.ts";

export type PastAttempt = {
  started: string | null;
  ended: string | null;
  status: string;
  activeMin: number | null;
  /** Steps ticked and planned, of this attempt. */
  stepsDone: number;
  stepsAll: number;
  /** The stuck reason in the owner's words; "" for a job not stuck. */
  reason: string;
  closedBy: "bot" | "engine" | null;
  note: string;
  steps: { text: string; done: boolean }[];
};
export type PastRow = {
  key: string;
  slug: string;
  name: string;
  task: string;
  /** How many times the member planned this task, in the filtered list; the newest attempt is `attempts[0]`. */
  tries: number;
  since: string;
  attempts: PastAttempt[];
};
export type PastPage = { rows: PastRow[]; total: number; jobs: number; offset: number; members: { slug: string; name: string }[] };

type Job = {
  slug: string;
  name: string;
  task: string;
  status: string;
  started: string | null;
  ended: string | null;
  note: string;
  steps: { text: string; done: boolean }[];
  activeMin: number | null;
  closedBy: "bot" | "engine" | null;
  closedReason: string;
};

/** The rows on a page. */
export const PAGE_SIZE = 50;
/** The attempts a folded row carries (newest first); the row says how many there were in all. */
export const ATTEMPTS_SENT = 10;

export type PastQuery = PastFilter & { member: string; q: string };
export const NO_QUERY: PastQuery = { when: "", outcome: "", reason: "", member: "", q: "" };

/** A task as the fold compares it: case, spacing and closing punctuation do not make it another task. */
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase().replace(/[\s.!;:,]+$/, "");

/** A job matches the scoreboard's filter, the member and every word of `q` in its task or note. With a window and no
 *  outcome, only done and stuck jobs count, as the scoreboard counts them. */
export function matches(j: Job, f: PastQuery, now: number): boolean {
  if (!jobMatches(j, f, now)) return false;
  if (f.when && !f.outcome && j.status !== "done" && j.status !== "stuck") return false;
  if (f.member && j.slug !== f.member) return false;
  const words = norm(f.q).split(" ").filter(Boolean);
  if (words.length) {
    const hay = norm(`${j.task} ${j.note}`);
    if (!words.every((w) => hay.includes(w))) return false;
  }
  return true;
}

const attemptOf = (j: Job): PastAttempt => ({
  started: j.started,
  ended: j.ended,
  status: j.status,
  activeMin: j.activeMin,
  stepsDone: j.steps.filter((s) => s.done).length,
  stepsAll: j.steps.length,
  reason: j.status === "stuck" ? reasonWords(j.closedReason) : "",
  closedBy: j.closedBy,
  note: j.note,
  steps: j.steps.map((s) => ({ text: s.text, done: s.done })),
});

/** Jobs (newest first) folded by member and task: one row per task a member planned, at its newest attempt's place. */
export function fold(jobs: Job[]): { row: Omit<PastRow, "attempts">; all: Job[] }[] {
  const groups = new Map<string, { row: Omit<PastRow, "attempts">; all: Job[] }>();
  const order: string[] = [];
  for (const j of jobs) {
    const key = `${j.slug}|${norm(j.task)}`;
    const g = groups.get(key);
    const day = (j.ended ?? j.started ?? "").slice(0, 10);
    if (g) {
      g.all.push(j);
      g.row.tries++;
      if (day && (!g.row.since || day < g.row.since)) g.row.since = day;
    } else {
      groups.set(key, { row: { key, slug: j.slug, name: j.name, task: j.task || "(untitled job)", tries: 1, since: day }, all: [j] });
      order.push(key);
    }
  }
  return order.map((k) => groups.get(k)!);
}

/** One page of folded rows for a query; `jobs` newest first, as pastJobs gives them. */
export function pastPage(jobs: Job[], f: PastQuery, offset: number, now: number, limit = PAGE_SIZE): PastPage {
  const hit = jobs.filter((j) => matches(j, f, now));
  const folded = fold(hit);
  const at = Math.max(0, Math.floor(offset) || 0);
  const rows = folded.slice(at, at + limit).map(({ row, all }) => ({ ...row, attempts: all.slice(0, ATTEMPTS_SENT).map(attemptOf) }));
  const seen = new Map<string, string>();
  for (const j of jobs) if (!seen.has(j.slug)) seen.set(j.slug, j.name);
  const members = [...seen].map(([slug, name]) => ({ slug, name })).sort((a, b) => a.name.localeCompare(b.name));
  return { rows, total: folded.length, jobs: hit.length, offset: at, members };
}

/** The query from an address's search part (the page's URL or the route's): unknown values are dropped. */
export function queryOf(p: URLSearchParams): PastQuery {
  const when = p.get("when");
  const outcome = p.get("outcome");
  return {
    when: when === "today" || when === "week" ? when : "",
    outcome: outcome === "done" || outcome === "stuck" ? outcome : "",
    reason: (p.get("reason") ?? "").slice(0, 120),
    member: /^[a-z0-9-]{1,40}$/.test(p.get("member") ?? "") ? p.get("member")! : "",
    q: (p.get("q") ?? "").slice(0, 120),
  };
}

/** The query as an address's search part, only what is set: "?outcome=stuck&when=week". */
export function searchOf(f: PastQuery): string {
  const p = new URLSearchParams();
  for (const k of ["when", "outcome", "reason", "member", "q"] as const) if (f[k]) p.set(k, f[k]);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const outcomeWord = (status: string) => (status === "done" ? "Done" : status === "stuck" ? "Stuck" : "Set aside");

export function tookWords(min: number | null): string {
  if (min === null) return "—";
  const m = Math.max(0, Math.floor(min));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function pickers(jobs: Job[]): { members: { slug: string; name: string }[]; reasons: { reason: string; n: number }[] } {
  const seen = new Map<string, string>();
  const why = new Map<string, number>();
  for (const j of jobs) {
    if (!seen.has(j.slug)) seen.set(j.slug, j.name);
    if (j.status === "stuck") {
      const w = reasonWords(j.closedReason);
      why.set(w, (why.get(w) ?? 0) + 1);
    }
  }
  return {
    members: [...seen].map(([slug, name]) => ({ slug, name })).sort((a, b) => a.name.localeCompare(b.name)),
    reasons: [...why].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n || a.reason.localeCompare(b.reason)),
  };
}

export function triedWords(r: Pick<PastRow, "tries" | "since"> & { attempts: { ended: string | null; started: string | null }[] }): string {
  if (r.tries < 2) return "";
  const newest = (r.attempts[0]?.ended ?? r.attempts[0]?.started ?? "").slice(0, 10);
  return r.since && newest && r.since !== newest ? `tried ${r.tries} times since ${r.since.slice(5)}` : `tried ${r.tries} times`;
}
