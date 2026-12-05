
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { COUNT_STARTS } from "./ext-about.ts";

export type ModelDay = { calls: number; tokens: number; est: number };
export type DayLike = {
  bots?: Record<string, number>;
  callers?: Record<string, Record<string, number>>;
  models?: Record<string, number>;
  byModel?: Record<string, Record<string, ModelDay>>;
  firstAt?: string;
  callersAt?: string;
  byModelAt?: string;
};
export type ModelUse = { label: string; model: string; calls: number; tokens: number; est: boolean };
export type MemberModels = {
  top: ModelUse | null;
  others: ModelUse[];
  calls: number;
  tokens: number;
  /** some of the tokens were the engine's estimate */
  est: boolean;
  perModel: boolean;
  /** the first day counted, when the per-member counts do not reach back the whole 7 days */
  callsSince: string | null;
  hours: number | null;
};

/** The hours from the first kept sample to now, rounded (at least 1). */
function hoursSince(day: string, d: DayLike | undefined, kind: "byModelAt" | "callersAt", now: number): number {
  const known = COUNT_STARTS[day]?.[kind as "byModelAt"];
  const kept = d?.[kind] ?? d?.firstAt;
  const at = [known, kept].filter((x): x is string => !!x).sort()[0] ?? `${day}T00:00:00`;
  return Math.max(1, Math.round((now - Date.parse(at)) / 3600e3));
}

export function hostLabel(host: string): string {
  return host.replace(/^api\./, "").replace(/\.com$/i, "") || host;
}

export function modelName(key: string): { label: string; model: string } {
  const i = key.indexOf("/");
  if (i < 0) return { label: hostLabel(key), model: hostLabel(key) };
  const model = key.slice(i + 1);
  return { label: `${hostLabel(key.slice(0, i))} ${model}`, model };
}

/** The window's days, oldest first: `days` many ending with `today`. */
export function windowDays(today: string, days = 7): string[] {
  const t = Date.parse(`${today}T12:00:00Z`);
  return Array.from({ length: days }, (_, i) => new Date(t - (days - 1 - i) * 86400e3).toISOString().slice(0, 10));
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** One member's 7 days from the history's days (today's entry may be the live counters). `names` are its name and aliases,
 *  as the engine's ledger writes them. */
export function memberModels(history: Record<string, DayLike>, names: string[], today: string, days = 7, now = Date.now()): MemberModels {
  const win = windowDays(today, days);
  const has = (d: DayLike | undefined) => !!d?.byModel && names.some((x) => d.byModel![x]);
  if (win.some((day) => has(history[day]))) {
    const per = new Map<string, ModelDay>();
    let first: string | null = null;
    let missing = false;
    for (const day of win) {
      const d = history[day];
      if (!has(d)) {
        if (!first) missing = true;
        continue;
      }
      first ??= day;
      for (const x of names)
        for (const [k, v] of Object.entries(d!.byModel![x] ?? {})) {
          const o = per.get(k) ?? { calls: 0, tokens: 0, est: 0 };
          per.set(k, { calls: o.calls + n(v.calls), tokens: o.tokens + n(v.tokens), est: o.est + n(v.est) });
        }
    }
    const ranked: ModelUse[] = [...per]
      .filter(([, v]) => v.calls || v.tokens)
      .sort((a, b) => b[1].calls - a[1].calls || b[1].tokens - a[1].tokens || a[0].localeCompare(b[0]))
      .map(([k, v]) => ({ ...modelName(k), calls: v.calls, tokens: v.tokens, est: v.est > 0 }));
    return {
      top: ranked[0] ?? null, others: ranked.slice(1), perModel: true,
      calls: ranked.reduce((a, r) => a + r.calls, 0), tokens: ranked.reduce((a, r) => a + r.tokens, 0), est: ranked.some((r) => r.est),
      callsSince: missing && first ? first : null,
      hours: missing && first ? hoursSince(first, history[first], "byModelAt", now) : null,
    };
  }
  const byHost = new Map<string, number>();
  const modelCalls = new Map<string, number>();
  let tokens = 0;
  let first: string | null = null;
  let missing = false;
  for (const day of win) {
    const d = history[day];
    if (!d) continue;
    for (const x of names) tokens += n(d.bots?.[x]);
    if (!d.callers) {
      missing = true;
      continue;
    }
    first ??= day;
    for (const [host, byBot] of Object.entries(d.callers)) {
      const c = names.reduce((a, x) => a + n(byBot?.[x]), 0);
      if (c) byHost.set(host, (byHost.get(host) ?? 0) + c);
    }
    for (const [m, c] of Object.entries(d.models ?? {})) modelCalls.set(m, (modelCalls.get(m) ?? 0) + n(c));
  }
  const label = (host: string) => {
    const best = [...modelCalls].filter(([m]) => m.startsWith(`${host}/`)).sort((a, b) => b[1] - a[1])[0];
    return best ? modelName(best[0]) : { label: hostLabel(host), model: hostLabel(host) };
  };
  const ranked: ModelUse[] = [...byHost].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([h, c]) => ({ ...label(h), calls: c, tokens: 0, est: false }));
  return {
    top: ranked[0] ?? null, others: ranked.slice(1), perModel: false,
    calls: ranked.reduce((a, r) => a + r.calls, 0), tokens, est: false, callsSince: missing && first ? first : null,
    hours: missing && first ? hoursSince(first, history[first], "callersAt", now) : null,
  };
}

export function short(v: number): string {
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`;
  if (v >= 1e4) return `${Math.round(v / 1e3)}k`;
  return v.toLocaleString("en-US");
}
const count = (v: number) => v.toLocaleString("en-US");
const tok = (v: number, est: boolean) => `${est ? "~" : ""}${short(v)}`;
const span = (m: MemberModels, long: boolean) => (m.hours !== null && m.hours !== undefined ? `${m.hours} h` : m.callsSince ? `since ${m.callsSince.slice(5)}` : long ? "7 days" : "7d");
const empty = (m: MemberModels | null | undefined): m is null | undefined => !m || (!m.calls && !m.tokens);

export function cardModel(last: { label: string; ts: string } | null | undefined, m: MemberModels | null | undefined): string {
  if (last) return modelName(last.label).model;
  if (empty(m)) return "—";
  return m.top ? `7d: ${m.top.model}` : `${count(m.calls)} calls / ${span(m, false)}`;
}
/** The words on hover and for a screen reader: which model is the last call's, then the 7 days' (`list`: one a line). */
export function cardModelWords(last: { label: string; ts: string } | null | undefined, list: string): string {
  return [last ? `Last call ${last.ts.slice(11, 16)}: ${modelName(last.label).label}` : "No call known yet", list ? `All its models, most used first:\n${list}` : ""].filter(Boolean).join("\n");
}

export function monitorLine(m: MemberModels | null | undefined): string {
  if (empty(m)) return "—";
  if (!m.top) return `${count(m.calls)} calls · ${tok(m.tokens, m.est)} tok / ${span(m, false)}`;
  const toks = m.perModel ? `${tok(m.top.tokens, m.top.est)} of ${tok(m.tokens, m.est)} tok` : `${tok(m.tokens, m.est)} tok`;
  return `${m.top.model}: ${count(m.top.calls)} of ${count(m.calls)} calls · ${toks} / ${span(m, false)}`;
}

export function modelParts(m: MemberModels | null | undefined): { head: string; others: number; tail: string } {
  if (empty(m)) return { head: "—", others: 0, tail: "" };
  if (!m.top) return { head: `${count(m.calls)} calls · ${tok(m.tokens, m.est)} tokens`, others: 0, tail: ` · ${span(m, true)}` };
  const toks = m.perModel ? `${tok(m.top.tokens, m.top.est)} of ${tok(m.tokens, m.est)} tokens` : `${tok(m.tokens, m.est)} tokens`;
  return { head: `Model: ${m.top.label}`, others: m.others.length, tail: `: ${count(m.top.calls)} of ${count(m.calls)} calls · ${toks} · ${span(m, true)}` };
}

/** The window's line as one string (the tests and the screen reader). */
export function modelLine(m: MemberModels | null | undefined): string {
  const p = modelParts(m);
  return `${p.head}${p.others ? ` +${p.others} other${p.others === 1 ? "" : "s"}` : ""}${p.tail}`;
}

export function spanLine(m: MemberModels | null | undefined): string {
  return m ? `over ${span(m, true)}` : "";
}

export function useLine(u: ModelUse, perModel: boolean): string {
  return `${u.label} · ${count(u.calls)} calls${perModel ? ` · ${tok(u.tokens, u.est)} tokens` : ""}`;
}
