
export type Published = {
  requests_per_minute?: number | null;
  requests_per_day?: number | null;
  tokens_per_minute?: number | null;
  tokens_per_day?: number | null;
  tokens_per_month?: number | null;
  requests_per_month?: number | null;
};
export type Terms = {
  chain_name?: string;
  model?: string;
  published?: Published | null;
  models?: Record<string, Published>;
  reset?: string;
  source_url?: string;
  checked?: string;
  verified?: boolean;
  ours?: { calls_per_day?: number | null; tokens_per_day?: number | null; tokens_per_month?: number | null; cooldown_minutes?: number | null; why?: string; config?: string } | null;
  proposal?: { raise?: Record<string, number>; remove_from_chain?: boolean; why?: string; status?: string } | null;
  note?: string;
};
export type Limit = {
  source?: string;
  status?: number;
  last_seen?: string;
  limit_requests?: string;
  remaining_requests?: string;
  reset_requests?: string;
  limit_tokens?: string;
  remaining_tokens?: string;
  reset_tokens?: string;
  retry_after?: string;
  quota?: { quotaMetric?: string; quotaId?: string; quotaValue?: string; retryDelay?: string } | null;
};
export type Ledger = {
  callsToday: number; tokensToday: number; tokensMonth: number; modelCalls: Record<string, number>;
  /** this month's calls to the host (the usage history's days, today live); 0 when not known */
  callsMonth?: number;
  modelUse?: Record<string, { calls: number; tokens: number }>;
};
export type Allowance = {
  host: string;
  chain: string;
  lines: string[];
  /** the model a per-model limit is measured on ("" when the whole host is) */
  model: string;
  source: { url: string; checked: string } | null;
  verified: boolean;
  /** what the bar measures: the provider's own limit for a day or a month */
  limit: number | null;
  used: number;
  unit: "requests" | "tokens";
  window: "today" | "this month";
  remaining: { n: number; unit: string; at: string } | null;
  resetsAt: string | null;
  resetNote: string;
  ours: { text: string; reached: boolean } | null;
  oursOnly: { at: string } | null;
  /** the provider itself refused (its limit or quota) */
  providerFull: boolean;
  proposal: { text: string; why: string } | null;
  estimate?: Estimate | null;
  /** the checker's note on the provider's terms */
  note: string;
};

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const n0 = (v: unknown) => Number(v) || 0;
const fmt = (v: number) => v.toLocaleString("en-US");

export function publishedLines(p: Published | null | undefined): string[] {
  if (!p) return [];
  const out: string[] = [];
  const add = (v: unknown, what: string) => {
    const x = num(v);
    if (x !== null) out.push(`${fmt(x)} ${what}`);
  };
  add(p.requests_per_minute, "requests/min");
  add(p.requests_per_day, "requests/day");
  add(p.tokens_per_minute, "tokens/min");
  add(p.tokens_per_day, "tokens/day");
  add(p.tokens_per_month, "tokens/month");
  add(p.requests_per_month, "requests/month");
  return out;
}

export function resetSeconds(v: string | undefined, now: number): number | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  if (/^\d{12,}$/.test(s)) return Math.max(0, (Number(s) - now) / 1000);
  if (/^\d{9,10}$/.test(s)) return Math.max(0, Number(s) - now / 1000);
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const m = /^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+)ms)?$/.exec(s);
  if (!m || !m.slice(1).some(Boolean)) return null;
  return n0(m[1]) * 3600 + n0(m[2]) * 60 + n0(m[3]) + n0(m[4]) / 1000;
}

/** The next reset by the provider's rule, in ms (null for a rolling window or an unknown rule). */
export function nextReset(rule: string | undefined, now: number): number | null {
  const r = (rule ?? "").toLowerCase();
  if (r.includes("midnight utc")) {
    const d = new Date(now);
    d.setUTCHours(24, 0, 0, 0);
    return d.getTime();
  }
  if (r.includes("midnight pacific")) return nextMidnightIn("America/Los_Angeles", now);
  if (r.includes("1st of the month")) {
    const d = new Date(now);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }
  if (r.includes("per minute")) return Math.floor(now / 60000) * 60000 + 60000;
  return null;
}

/** The next midnight in a time zone, as a moment. */
export function nextMidnightIn(tz: string, now: number): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(now)).map((p) => [p.type, p.value]));
  const sinceMidnight = ((Number(parts.hour) % 24) * 3600 + Number(parts.minute) * 60 + Number(parts.second)) * 1000;
  return Math.floor(now / 1000) * 1000 - sinceMidnight + 86400e3;
}

/** The newest provider word among a host's models (the "host/model" keys of provider-limits.json). */
function newestLimit(limits: Record<string, Limit>, host: string): Limit | null {
  return Object.entries(limits)
    .filter(([k]) => k === host || k.startsWith(`${host}/`))
    .map(([, v]) => v)
    .sort((a, b) => String(b.last_seen ?? "").localeCompare(String(a.last_seen ?? "")))[0] ?? null;
}

export function allowanceOf(host: string, t: Terms | null | undefined, limits: Record<string, Limit>, ledger: Ledger, now: number,
  opts: { chain?: string; lastTest?: { ok: boolean; at: string } | null; pausedSince?: string | null } = {}): Allowance {
  // a host with per-model terms (Gemini): the most-used model's terms today
  let pub: Published | null = t?.published ?? null;
  let model = t?.model ?? "";
  if (!pub && t?.models) {
    const top = Object.entries(ledger.modelCalls).filter(([k]) => k.startsWith(`${host}/`)).sort((a, b) => b[1] - a[1])[0]?.[0]?.slice(host.length + 1);
    model = top && t.models[top] ? top : Object.keys(t.models)[0] ?? "";
    pub = (model && t.models[model]) || null;
  }
  const mu = model ? ledger.modelUse?.[`${host}/${model}`] : undefined;
  const callsToday = mu ? mu.calls : ledger.callsToday;
  const tokensToday = mu ? mu.tokens : ledger.tokensToday;
  // the bar: a day's or a month's limit, tokens before requests
  let limit: number | null = null;
  let unit: Allowance["unit"] = "requests";
  let window: Allowance["window"] = "today";
  let used = callsToday;
  if (num(pub?.tokens_per_day) !== null) [limit, unit, used] = [num(pub!.tokens_per_day), "tokens", tokensToday];
  else if (num(pub?.requests_per_day) !== null) [limit, unit, used] = [num(pub!.requests_per_day), "requests", callsToday];
  else if (num(pub?.tokens_per_month) !== null) [limit, unit, window, used] = [num(pub!.tokens_per_month), "tokens", "this month", ledger.tokensMonth];
  else if (num(pub?.requests_per_month) !== null) [limit, unit, window, used] = [num(pub!.requests_per_month), "requests", "this month", ledger.callsMonth ?? 0];
  else {
    unit = ledger.tokensToday ? "tokens" : "requests";
    used = ledger.tokensToday || ledger.callsToday;
  }
  // the provider's own word
  const l = newestLimit(limits, host);
  let remaining: Allowance["remaining"] = null;
  let resetsAt = nextReset(t?.reset, now);
  let providerFull = false;
  if (l) {
    const at = String(l.last_seen ?? "");
    if (l.remaining_requests !== undefined && /^\d+$/.test(l.remaining_requests)) {
      remaining = { n: Number(l.remaining_requests), unit: "requests", at };
      // the provider's count of requests is the bar when the limit is in requests
      if (unit === "requests" && l.limit_requests && /^\d+$/.test(l.limit_requests)) [limit, used] = [Number(l.limit_requests), Number(l.limit_requests) - remaining.n];
      const s = resetSeconds(l.reset_requests, now);
      if (s !== null && unit === "requests") resetsAt = now + s * 1000;
    } else if (l.remaining_tokens !== undefined && /^\d+$/.test(l.remaining_tokens)) remaining = { n: Number(l.remaining_tokens), unit: "tokens", at };
    if (l.quota || l.status === 429) {
      const perDay = /PerDay/i.test(l.quota?.quotaId ?? "");
      const seen = Date.parse(at);
      // a refusal counts while its window has not passed: today for a per-day quota, else the retry delay or a minute
      const wait = resetSeconds(l.quota?.retryDelay ?? l.retry_after, now);
      const until = perDay ? (nextReset("midnight Pacific", seen || now) ?? now) : (seen || now) + (wait ?? 60) * 1000;
      if (until > now) {
        providerFull = true;
        if (!remaining) remaining = { n: 0, unit: perDay ? "requests today" : unit, at };
        resetsAt = until;
      }
    }
  }
  const o = t?.ours ?? null;
  const oursParts: string[] = [];
  let reached = false;
  if (o) {
    if (num(o.calls_per_day) !== null) {
      oursParts.push(`${fmt(o.calls_per_day!)} calls/day`);
      reached ||= ledger.callsToday >= o.calls_per_day!;
    }
    if (num(o.tokens_per_day) !== null) {
      oursParts.push(`${fmt(o.tokens_per_day!)} tokens/day`);
      reached ||= ledger.tokensToday >= o.tokens_per_day!;
    }
    if (num(o.tokens_per_month) !== null) {
      oursParts.push(`${fmt(o.tokens_per_month!)} tokens/month`);
      reached ||= ledger.tokensMonth >= o.tokens_per_month!;
    }
  }
  const ours = oursParts.length ? { text: `our pacing cap ${oursParts.join(", ")}`, reached } : null;
  const heldBy = reached ? `${new Date(now).toISOString().slice(0, 10)}T00:00:00` : opts.pausedSince ?? null;
  const test = opts.lastTest;
  const oursOnly = heldBy && test?.ok && !providerFull && test.at >= heldBy.slice(0, 19) ? { at: test.at } : null;
  const raise = t?.proposal?.raise ? Object.entries(t.proposal.raise).map(([k, v]) => `${k.replace(/_/g, " ")} ${fmt(Number(v))}`).join(", ") : "";
  return {
    host, chain: t?.chain_name ?? opts.chain ?? host,
    lines: publishedLines(pub),
    model: mu ? model : "",
    source: t?.source_url ? { url: t.source_url, checked: t.checked ?? "" } : null,
    verified: !!t?.verified,
    limit, used: Math.max(0, used), unit, window, remaining,
    resetsAt: resetsAt === null ? null : new Date(resetsAt).toISOString(),
    resetNote: t?.reset && !/^unverified/i.test(t.reset) ? t.reset : "reset not known",
    ours, oursOnly, providerFull,
    proposal: !t?.proposal || t.proposal.status === "approved"
      ? null
      : t.proposal.remove_from_chain
        ? { text: "propose removing it from the chain", why: t.proposal.why ?? "" }
        : raise
          ? { text: `propose raising: ${raise}`, why: t.proposal.why ?? "" }
          : null,
    note: typeof t?.note === "string" ? t.note : "",
  };
}

export function allowancePct(a: Allowance): number | null {
  if (a.providerFull) return 100;
  return a.limit ? Math.round((a.used / a.limit) * 100) : null;
}


export const ESTIMATE_MIN_DAYS = 3;
export const ESTIMATE_WINDOW_DAYS = 30;
/** the engine keeps this many refusals per host (common/observed.py): before the oldest kept one, a clean day is unknown */
const SEEN_KEPT = 20;
/** a learned number the provider has answered past by this much in one day was not its limit for the whole host (Gemini: 42 learned from one model, 454 calls in a day) */
const LEARNED_OVERRUN = 2;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type Observed = {
  seen?: { date?: string; period?: string }[];
  learned?: { calls_per_day?: number; tokens_per_day?: number; from?: string[]; set_at?: string } | null;
};
export type EstimateDay = { outcomes?: Record<string, { ok?: number; refused?: number }>; hosts?: Record<string, { tokens?: number }> };
export type Estimate = {
  kind: "learned" | "best day";
  value: number;
  unit: "requests" | "tokens";
  /** today's count on the same measure: calls or tokens for a learned limit, answered calls for a best day */
  used: number;
  pct: number;
  label: string;
  basis: string;
  today: string;
  ourCap: string | null;
};

const shortDate = (d: string) => {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(d);
  return m && MONTHS[+m[1] - 1] ? `${MONTHS[+m[1] - 1]} ${+m[2]}` : "";
};

/** Calls the host answered on a day, over its models, and whether any was refused for a reason other than a rate limit. */
function dayOf(host: string, d: EstimateDay | undefined): { ok: number; refused: number } {
  const out = { ok: 0, refused: 0 };
  for (const [m, v] of Object.entries(d?.outcomes ?? {})) {
    if (!m.startsWith(`${host}/`)) continue;
    out.ok += Number(v?.ok) || 0;
    out.refused += Number(v?.refused) || 0;
  }
  return out;
}

/** The estimate for a provider with no published limit: the limit the engine learned from its refusals, otherwise the most it
 *  answered in one day that had no day-limit refusal, over the last 30 days without today. Null under 3 days of data. */
export function estimateOf(a: Allowance, observed: Observed | null | undefined, days: Record<string, EstimateDay>, today: string, counts: { calls: number; tokens: number }): Estimate | null {
  if (a.limit !== null) return null;
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - ESTIMATE_WINDOW_DAYS * 86400e3).toISOString().slice(0, 10);
  const past = Object.keys(days).filter((d) => d >= from && d < today).sort();
  const answered = past.filter((d) => dayOf(a.host, days[d]).ok > 0);
  if (answered.length < ESTIMATE_MIN_DAYS) return null;
  const ourCap = a.ours ? a.ours.text.replace(/^our pacing cap /, "") : null;
  const build = (kind: Estimate["kind"], value: number, unit: Estimate["unit"], used: number, label: string, basis: string, today: string): Estimate =>
    ({ kind, value, unit, used, pct: Math.round((used / value) * 100), label, basis, today, ourCap });

  const l = observed?.learned;
  const learnedCalls = Number(l?.calls_per_day) || 0;
  const learnedTokens = Number(l?.tokens_per_day) || 0;
  const learnedPeak = Math.max(0, ...[...answered, today].map((d) => (learnedCalls ? dayOf(a.host, days[d]).ok : Number(days[d]?.hosts?.[a.host]?.tokens) || 0)), learnedCalls ? 0 : counts.tokens);
  if ((learnedCalls > 0 || learnedTokens > 0) && learnedPeak <= (learnedCalls || learnedTokens) * LEARNED_OVERRUN) {
    const value = learnedCalls || learnedTokens;
    const unit = learnedCalls ? "requests" : "tokens";
    const used = learnedCalls ? counts.calls : counts.tokens;
    const when = shortDate(l?.set_at ?? l?.from?.[l.from.length - 1] ?? "");
    return build("learned", value, unit, used, `learned limit ${value.toLocaleString("en-US")} ${unit}/day`, `${when ? `learned ${when}, ` : ""}when the provider refused a call`, `${used.toLocaleString("en-US")} ${unit} today`);
  }

  const seen = observed?.seen ?? [];
  const limitDays = new Set(seen.filter((s) => s.period === "day" || s.period === "month").map((s) => s.date));
  const known = seen.length >= SEEN_KEPT ? seen.map((s) => s.date ?? "").filter(Boolean).sort()[0] ?? "" : "";
  const clean = answered.filter((d) => d >= known && !limitDays.has(d) && dayOf(a.host, days[d]).refused === 0);
  if (clean.length < ESTIMATE_MIN_DAYS) return null;
  const best = clean.reduce((b, d) => (dayOf(a.host, days[d]).ok > dayOf(a.host, days[b]).ok ? d : b));
  const value = dayOf(a.host, days[best]).ok;
  const used = dayOf(a.host, days[today]).ok;
  return build("best day", value, "requests", used, `most answered in one day with no day-limit refusal: ${value.toLocaleString("en-US")}`, `${shortDate(best)}, last ${ESTIMATE_WINDOW_DAYS} days`, `${used.toLocaleString("en-US")} answered today`);
}

/** The meter's top-right words: always says "estimate", and past it is plain words, never a red over-100%. */
export const estimateHeader = (e: Estimate) => (e.pct > 100 ? "past our estimate" : `estimate ${e.pct}%`);

export const estimateCaption = (e: Estimate) =>
  `${e.pct > 100 ? "past our estimate" : `estimate ${e.pct}%`} of ${e.kind === "learned" ? "learned limit" : "best day"}${e.ourCap ? ` · our cap ${e.ourCap}` : ""}`;

export function resetWords(iso: string | null, now: number): string {
  if (!iso) return "";
  const at = Date.parse(iso);
  const mins = Math.max(0, Math.round((at - now) / 60000));
  const hhmm = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const inWords = mins >= 2 * 1440 ? `in ${Math.round(mins / 1440)} days` : mins >= 90 ? `in ${Math.round(mins / 60)} h` : `in ${mins} min`;
  return `resets ${mins >= 1440 ? new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + " " : ""}${hhmm} · ${inWords}`;
}
