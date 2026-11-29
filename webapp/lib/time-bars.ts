// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { kindOf, reasonLabel } from "./checks.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { localDay, localIso } from "./local-time.ts";
import type { RefusalDay, RefusalReason } from "./work-plan";

export type By = "hour" | "day" | "week" | "month";
export type Span = Exclude<By, "day">;
export const BYS: { by: By; label: string }[] = [
  { by: "hour", label: "Hours" },
  { by: "day", label: "Days" },
  { by: "week", label: "Weeks" },
  { by: "month", label: "Months" },
];

/** The view the address asks for; Days when it names none or something else. */
export function byOf(p: URLSearchParams): By {
  const v = p.get("by");
  return v === "hour" || v === "week" || v === "month" ? v : "day";
}

/** The address's query for a view, its other params kept; Days drops ?by= (the default), so the plain page stays Days. */
export function searchWithBy(search: string, by: By): string {
  const p = new URLSearchParams(search);
  if (by === "day") p.delete("by");
  else p.set("by", by);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Hours: the route reads the last 48; a row shows 12 at least. Weeks and months: it reads this far back (the actions
 *  tables keep every row since a member started, about 58 days today), and a row shows what there is. */
export const HOURS_READ = 48;
export const WEEKS_READ = 52;
export const MONTHS_READ = 24;
export const MIN_BARS: Record<Span, number> = { hour: 12, week: 1, month: 1 };

export const LOW_BY: Record<Span, number> = { hour: 10, week: 100, month: 300 };

export const GROUP_LEN: Record<Span, number> = { hour: 13, week: 10, month: 7 };

const p2 = (n: number) => String(n).padStart(2, "0");
const noon = (day: string) => new Date(`${day}T12:00:00`);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** A day n days on (or back), at local noon so a clock change never skips one. */
export function addDays(day: string, n: number): string {
  const d = noon(day);
  d.setDate(d.getDate() + n);
  return localDay(d);
}

export function mondayOf(day: string): string {
  const d = noon(day);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDay(d);
}

export function addMonths(month: string, n: number): string {
  const i = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${p2((i % 12) + 1)}`;
}

export const hourKey = (ms: number) => localIso(ms).slice(0, 13);

/** The bucket a read row's key or a ts belongs to: its hour, its week's Monday, its month. */
export function bucketOf(by: Span, key: string): string {
  return by === "hour" ? key.slice(0, 13) : by === "week" ? mondayOf(key.slice(0, 10)) : key.slice(0, 7);
}

/** The buckets a view reads, oldest first, the current (partial) one last. */
export function bucketKeys(by: Span, now: number): string[] {
  const out: string[] = [];
  if (by === "hour") {
    for (let i = HOURS_READ - 1; i >= 0; i--) out.push(hourKey(now - i * 3600e3));
    return [...new Set(out)]; // a clock set back would name an hour twice
  }
  const today = localDay(now);
  if (by === "week") {
    const last = mondayOf(today);
    for (let i = WEEKS_READ - 1; i >= 0; i--) out.push(addDays(last, -7 * i));
    return out;
  }
  const last = today.slice(0, 7);
  for (let i = MONTHS_READ - 1; i >= 0; i--) out.push(addMonths(last, -i));
  return out;
}

/** The numbers beside the bars: `head` the current bucket; `window` what the reasons and the arrow cover (the last 24
 *  hours; this week; this month); `prev` the same stretch just before (the 24 hours before; the week or month before). */
export function windowsOf(by: Span, keys: string[]): { head: string; window: string[]; prev: string[] } {
  const head = keys[keys.length - 1];
  if (by === "hour") return { head, window: keys.slice(-24), prev: keys.slice(-48, -24) };
  return { head, window: [head], prev: keys.length > 1 ? [keys[keys.length - 2]] : [] };
}

/** What a bar shows: `top` under it (the hour at each midnight and every sixth hour, and the current one; a week's Monday
 *  date; a month's name), `under` on the bottom line (the date at midnight; the month on its first week; the year on
 *  January), a faint `divider` before it there, and its `name` in words for the tap ("so far" on the current one). */
export function barLabel(by: Span, key: string, current = false): { top: string; under: string; divider: boolean; name: string } {
  if (by === "hour") {
    const h = Number(key.slice(11, 13));
    const day = key.slice(0, 10);
    return {
      top: h % 6 === 0 || current ? p2(h) : "",
      under: h === 0 ? `${day.slice(5, 7)}/${day.slice(8, 10)}` : "",
      divider: h === 0,
      name: `${day.slice(5)} ${p2(h)}:00-${p2((h + 1) % 24)}:00${current ? " (this hour, so far)" : ""}`,
    };
  }
  if (by === "week") {
    const end = addDays(key, 6);
    const first = Number(key.slice(8, 10)) <= 7;
    return {
      top: String(Number(key.slice(8, 10))),
      under: first ? MONTHS[Number(key.slice(5, 7)) - 1] : "",
      divider: first,
      name: `Week of ${key.slice(5)} to ${end.slice(5)}${current ? " (this week, so far)" : ""}`,
    };
  }
  const m = Number(key.slice(5, 7));
  return { top: MONTHS[m - 1], under: m === 1 ? key.slice(0, 4) : "", divider: m === 1, name: `${MONTH_NAMES[m - 1]} ${key.slice(0, 4)}${current ? " (so far)" : ""}` };
}

/** The words beside the bars, by view. */
export const SPAN_WORDS: Record<Span, { head: string; window: string; prev: string; same: string; unit: string; none: string; apart: string }> = {
  hour: { head: "this hour", window: "last 24 hours", prev: "the 24 hours before", same: "= 24 h before", unit: "hour", none: "nothing refused in 24 hours", apart: "in 24 hours" },
  week: { head: "this week", window: "this week", prev: "week before", same: "= week before", unit: "week", none: "nothing refused this week", apart: "this week" },
  month: { head: "this month", window: "this month", prev: "month before", same: "= month before", unit: "month", none: "nothing refused this month", apart: "this month" },
};

export type Row = Record<string, string | number | null>;

/** One member's bars in a view. `buckets` start at the member's first action when that falls inside the read (`trimmed`,
 *  so the row can say "since <first>"); `first` is that action's day. */
export type RefusalSpan = {
  slug: string;
  by: Span;
  buckets: RefusalDay[];
  head: RefusalDay;
  window: RefusalDay;
  prev: RefusalDay;
  reasons: RefusalReason[];
  first: string | null;
  trimmed: boolean;
  error: string | null;
};

const empty = (day: string): RefusalDay => ({ day, allowed: 0, refused: 0, fence: 0, held: 0, failed: 0, closed: 0 });
const add = (a: RefusalDay, d: RefusalDay): RefusalDay => ({ day: a.day, allowed: a.allowed + d.allowed, refused: a.refused + d.refused, fence: a.fence + d.fence, held: a.held + d.held, failed: a.failed + d.failed, closed: a.closed + d.closed });

/** A member's view from its grouped read (`rows`: k, v, t, n, as the day view's read with the bucket's key), its newest
 *  refusals in the window (`cases`: ts, v, t, b, w) and its first action's ts. Counted as the day view counts: kindOf
 *  each verdict; the reasons the window's top five, never fence or accepted, each with its three newest cases. */
export function spanOf(slug: string, by: Span, now: number, rows: Row[], cases: Row[], first: string | null, error: string | null = null): RefusalSpan {
  const keys = bucketKeys(by, now);
  const { head, window, prev } = windowsOf(by, keys);
  const inWindow = new Set(window);
  const byKey = new Map<string, RefusalDay>();
  const merged = new Map<string, { kind: RefusalReason["kind"]; n: number; raw: string }>();
  for (const r of rows) {
    const k = bucketOf(by, String(r.k));
    const d = byKey.get(k) ?? empty(k);
    const v = String(r.v ?? "");
    const n = Number(r.n);
    const kind = kindOf(v);
    d[kind] += n;
    if (kind !== "allowed" && kind !== "fence" && inWindow.has(k)) {
      const key = reasonLabel(v, String(r.t ?? ""));
      const m = merged.get(key) ?? { kind, n: 0, raw: v.replace(/^(rejected|failed|held):\s*/i, "").slice(0, 400) };
      m.n += n;
      merged.set(key, m);
    }
    byKey.set(k, d);
  }
  const start = first ? bucketOf(by, first) : null;
  const trimmed = start !== null && start > keys[0];
  const buckets = keys.filter((k) => start === null || k >= start).map((k) => byKey.get(k) ?? empty(k));
  const sum = (ks: string[], name: string) => ks.map((k) => byKey.get(k) ?? empty(k)).reduce(add, empty(name));
  const reasons: RefusalReason[] = [...merged.entries()]
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, 5)
    .map(([reason, m]) => ({
      reason,
      kind: m.kind,
      n: m.n,
      raw: m.raw,
      cases: cases
        .filter((c) => reasonLabel(String(c.v ?? ""), String(c.t ?? "")) === reason)
        .slice(0, 3)
        .map((c) => ({ ts: String(c.ts), business: String(c.b ?? "").slice(0, 80), tried: `${String(c.t ?? "")}${c.w ? `: ${String(c.w).slice(0, 120)}` : ""}` })),
    }));
  return {
    slug,
    by,
    buckets: error ? [] : buckets,
    head: byKey.get(head) ?? empty(head),
    window: sum(window, SPAN_WORDS[by].window),
    prev: sum(prev, SPAN_WORDS[by].prev),
    reasons,
    first: first ? first.slice(0, 10) : null,
    trimmed,
    error,
  };
}
