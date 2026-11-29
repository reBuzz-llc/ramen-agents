// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { reasonWords } from "./past-board.ts";

type Job = { slug: string; name: string; task: string; status: string; started: string | null; ended: string | null; activeMin: number | null; closedReason: string };

export type DayBar = {
  key: string;
  task: string;
  status: string;
  reason: string;
  started: string | null;
  ended: string | null;
  activeMin: number | null;
  /** Minutes after midnight where the bar starts (0 for a job begun the day before). */
  at: number;
  /** The bar's length in minutes: the active time; the wall clock when the job carries none (`wall` then). */
  len: number;
  wall: boolean;
};
export type DayLanes = { day: string; lanes: { slug: string; name: string; bars: DayBar[] }[]; jobs: number };

const DAY_MIN = 24 * 60;
const minuteOf = (iso: string) => Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));

export function dayLanes(jobs: Job[], day: string): DayLanes {
  const by = new Map<string, { slug: string; name: string; bars: DayBar[] }>();
  let n = 0;
  for (const j of jobs) {
    const s = j.started ?? j.ended, e = j.ended ?? j.started;
    if (!s || !e || s.slice(0, 10) > day || e.slice(0, 10) < day) continue;
    const from = s.slice(0, 10) < day ? 0 : minuteOf(s);
    const to = e.slice(0, 10) > day ? DAY_MIN : minuteOf(e);
    const wall = j.activeMin === null;
    let len = wall ? Math.max(0, to - from) : Math.max(0, j.activeMin!);
    let at = from;
    if (!j.started && !wall) at = Math.max(0, to - len); // placed by its end
    // never past the job's own end on this day (a job begun the day before spent part of its active time then)
    len = Math.max(0, Math.min(len, to - at, DAY_MIN - at));
    const lane = by.get(j.slug) ?? { slug: j.slug, name: j.name, bars: [] };
    lane.bars.push({ key: `${j.slug}|${j.started ?? ""}|${j.ended ?? ""}|${j.task}`, task: j.task || "(untitled job)", status: j.status, reason: j.status === "stuck" ? reasonWords(j.closedReason) : "", started: j.started, ended: j.ended, activeMin: j.activeMin, at, len, wall });
    by.set(j.slug, lane);
    n++;
  }
  const lanes = [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  for (const l of lanes) l.bars.sort((a, b) => a.at - b.at);
  return { day, lanes, jobs: n };
}

export function dayOf(v: string | null, now: number): string {
  if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The day before or after, as a local date. */
export function stepDay(day: string, by: number): string {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + by);
  return dayOf(null, d.getTime());
}
