
type Job = { status: string; ended: string | null; activeMin: number | null; closedReason: string; closedBy?: string | null };

/** "Not recorded": a stuck job the engine closed without a reason. */
export const NO_REASON = "not recorded";

export function reasonWords(raw: string): string {
  const r = raw.replace(/\s+/g, " ").trim();
  if (!r) return NO_REASON;
  let m = /^no progress (\d+) ?h$/i.exec(r);
  if (m) return `no progress for ${m[1]} ${m[1] === "1" ? "hour" : "hours"}`;
  m = /^no write (\d+) ?h$/i.exec(r);
  if (m) return `no write for ${m[1]} ${m[1] === "1" ? "hour" : "hours"}`;
  const fixed: Record<string, string> = {
    "row blocked today": "row blocked today",
    rested: "closed when the member rested",
    "role guard": "outside the member's role",
    "domain cap": "site's daily limit reached",
    "goal changed": "its goal changed",
    "unbacked done": "marked done with nothing to show",
    cleared: "cleared by hand",
    "package blocked": "package blocked",
  };
  if (fixed[r.toLowerCase()]) return fixed[r.toLowerCase()];
  if (/^the bot:/i.test(r)) return "the member gave up";
  return r.length > 80 ? `${r.slice(0, 79)}…` : r;
}

export type Window = {
  done: number;
  stuck: number;
  /** Stuck share of done + stuck, whole percent rounded down (72.9 reads 72). Null with no jobs. */
  stuckPct: number | null;
  /** Active minutes summed over the jobs that carry them, and how many do (older jobs have none). */
  activeMin: number;
  timed: number;
  /** The three most common stuck reasons, in the owner's words, most first (ties by name). */
  reasons: { reason: string; n: number }[];
};
export type PastBoard = { today: Window; week: Window; asOf: string };
export type When = "today" | "week";

const dayOf = (ended: string | null) => (ended ? ended.slice(0, 10) : "");
const localDay = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The days a window covers, as local dates: today, or today and the six days before it. */
export function windowDays(when: When, now: number): Set<string> {
  const days = new Set<string>();
  const d = new Date(now);
  for (let i = 0; i < (when === "today" ? 1 : 7); i++) days.add(localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i, 12).getTime()));
  return days;
}

export function windowOf(jobs: Job[], days: Set<string>): Window {
  let done = 0, stuck = 0, activeMin = 0, timed = 0;
  const why = new Map<string, number>();
  for (const j of jobs) {
    if (!days.has(dayOf(j.ended))) continue;
    if (j.status === "done") done++;
    else if (j.status === "stuck") {
      stuck++;
      const w = reasonWords(j.closedReason);
      why.set(w, (why.get(w) ?? 0) + 1);
    } else continue;
    if (j.activeMin !== null) {
      activeMin += j.activeMin;
      timed++;
    }
  }
  const all = done + stuck;
  const reasons = [...why].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n || a.reason.localeCompare(b.reason)).slice(0, 3);
  return { done, stuck, stuckPct: all ? Math.floor((stuck * 100) / all) : null, activeMin, timed, reasons };
}

export function pastBoard(jobs: Job[], now: number): PastBoard {
  return { today: windowOf(jobs, windowDays("today", now)), week: windowOf(jobs, windowDays("week", now)), asOf: new Date(now).toISOString() };
}

export function hoursWords(min: number): string {
  const m = Math.max(0, Math.floor(min));
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** What a tap on the scoreboard shows: a window, an outcome, a reason (in the owner's words). */
export type PastFilter = { when: When | ""; outcome: "done" | "stuck" | ""; reason: string };
export const NO_FILTER: PastFilter = { when: "", outcome: "", reason: "" };

export function jobMatches(j: Job, f: PastFilter, now: number): boolean {
  if (f.when && !windowDays(f.when, now).has(dayOf(j.ended))) return false;
  if (f.outcome && j.status !== f.outcome) return false;
  if (f.reason && (j.status !== "stuck" || reasonWords(j.closedReason) !== f.reason)) return false;
  return true;
}

export function filterWords(f: PastFilter): string {
  return [f.outcome, f.when === "today" ? "today" : f.when === "week" ? "last 7 days" : "", f.reason].filter(Boolean).join(" · ");
}
