import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import type { BotProfile } from "./bot";
import { BOTS_DIR, byName, CODE_ROOT, readConfig } from "./bots";
import { agentPids, flags } from "./control";
import { KEYS_DIR, providerCatalog, type ProviderInfo } from "./keys";
import { serviceStatuses } from "./services";
import { CHECKABLE, PAID_ONLY } from "./key-pages";
import { noKeyHere } from "./key-local";
import { keyUsers } from "./key-users";
import { homedir } from "node:os";
import { dahlLine, healthLine, type DahlKey, type Health, type KeyTest } from "./key-health";
import { allowanceOf, estimateOf, type Allowance, type EstimateDay, type Limit, type Observed, type Terms } from "./provider-allowance";
import { specsOf, type ArenaOurs, type Outcome, type Specs } from "./provider-specs";
import { mergeDay, readHistory, snapshot } from "./usage-history";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { localDay } from "./local-time.ts";
import { NEW_KEY, OWN_KINDS, OWN_PREFIX_KINDS } from "./ext-keys";
import { ARENA_FILE } from "./ext-about";

const SHARED = path.join(BOTS_DIR, "common-data", "shared-state");
const WATCH = path.join(BOTS_DIR, "common-data", "provider-watch-report.md");
const PAUSE_MIN = 15;

export type KeyKind = "AI model" | "Email check" | "Search" | "Storage" | "Workspace" | "Writing" | "Peek API" | "Portal API" | "Hosting" | "Database" | "Sign-in" | "Link signing" | "Scraping" | "Web previews" | "Other";
export type KeyRow = {
  name: string;
  allowance?: Allowance;
  specs?: Specs;
  file: string | null; // the key file on disk, or null when the provider is known but has no key
  kind: KeyKind;
  usedBy: string[]; // bots whose model chain includes it (models), or what uses it (services)
  position: string;
  stoppedBy: string[]; // stopped bots whose chain also lists it: they hold nothing while stopped
  free: string; // the free tier as recorded (limits)
  paid: boolean; // pay-as-you-go: kept only as a last resort
  local?: boolean; // a model on this Mac that asks for no key (lib/key-local.ts): no key file, Test or Delete
  today: string; // usage today in words
  callsToday: number;
  tokensToday: number;
  limitHits24h: number; // rate-limit or daily-cap refusals in the last 24 h
  lastLimit: string | null; // when it last hit one
  available: "ready" | "on file" | "paused" | "limited" | "not working" | "no key" | "unused";
  pauseMin: number; // how long the bots skip it after a limit hit (from the engine's own log line)
  testable?: boolean; // a model provider the bots know, or a key with a free check (lib/key-checks.ts): the page's Test
  liveUsers?: string[]; // what on this Mac (or off it) uses the key file: Delete is off while there is any
  savedAt?: string | null; // when the key file was last written (local "MM-DD HH:MM"), so a pasted key shows it is there
  note: string;
};
export type UsageBar = {
  group: "Free quotas" | "Bot daily budgets";
  other?: boolean; // a service's quota (email checks, Tavily), shown under Other keys, not with the AI model keys
  sub?: boolean; // a bot under the fleet pool bar, drawn indented
  label: string;
  used: number;
  limit: number | null; // null = no cap (shown without a bar)
  detail: string;
  resetsAt: string | null;
  resetNote: string; // what the reset is based on
  badge?: string; // shown instead of a percent (a pause)
  key?: string; // the key row it belongs to
  allowance?: Allowance;
};
export type KeyOverview = {
  fleetTokens: number; // every bot's model tokens today (the same count the token pool uses)
  rows: KeyRow[];
  usage: UsageBar[];
  watch: { date: string; changed: string; headline: string } | null;
  generatedAt: string;
};

// Free-tier limits as the owner's notes and the providers' pages record them (memory, providers-found.md).
const FREE: Record<string, string> = {
  groq: "8k tokens/min, 200k tokens/day per model",
  gemini: "free tier, per-minute and per-day caps",
  "ollama-cloud": "free plan, hourly and daily caps",
  zai: "glm-4.5-flash at $0",
  openrouter: "~50 requests/day on :free models",
  speka: "$1 of usage a month",
  mistral: "free plan (activate in console)",
  orcarouter: "free models (account must be established)",
  quickemailverification: "100 checks a day",
  sniffmail: "500 basic checks a month",
  ezverify: "200 checks a month",
  tavily: "1,000 credits a month (fleet cap 30/day)",
  "cloudflare-r2": "10 GB storage free (needs R2 switched on)",
  // Scout finds with a saved key; terms as the Scout recorded them (providers-found.md).
  "dahl-inference": "free models (GLM-5.3 Flash, MiniMax M2.7, DeepSeek V4 Flash); limits not checked yet",
  textperfector: "10 corrections a day",
};
const PAID = PAID_ONLY;
// Keys saved before any bot is wired to them, with what they wait for, come from lib/ext-keys.ts (NEW_KEY).
const SERVICE_KIND: Record<string, KeyKind> = {
  quickemailverification: "Email check",
  sniffmail: "Email check",
  ezverify: "Email check",
  tavily: "Search",
  "cloudflare-r2": "Storage",
  orcarouter: "AI model",
  textperfector: "Writing",
  // a key the bots do not call as a model is named for what it is, and an unknown one is "Other", never a model by default
  "cloudflare-pages": "Hosting",
  ...(OWN_KINDS as Record<string, KeyKind>), // this install's own keys (lib/ext-keys.ts)
  apify: "Scraping",
  microlink: "Web previews",
  langsearch: "Search",
  "dahl-inference": "AI model",
  dahl: "AI model",
  freetheai: "AI model",
};

const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

async function json<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(/*turbopackIgnore: true*/ file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

/** Rate-limit or daily-cap refusals per host over the last 24 h, from every bot's log. */
async function limitEvents(bots: BotProfile[]): Promise<Map<string, { n: number; last: string; pauseMin: number }>> {
  const since = new Date(Date.now() - 24 * 3600e3);
  const sinceIso = new Date(since.getTime() - since.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
  const out = new Map<string, { n: number; last: string; pauseMin: number }>();
  for (const bot of bots) {
    let text = "";
    try {
      const file = path.join(path.dirname(bot.configPath), "workspace", "logs", "explorer.jsonl");
      const st = await stat(/*turbopackIgnore: true*/ file);
      // The tail is enough for 24 h and keeps a multi-megabyte log cheap.
      const buf = await readFile(/*turbopackIgnore: true*/ file);
      text = buf.subarray(Math.max(0, st.size - 4_000_000)).toString("utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n")) {
      if (!line.includes("rate limit or daily cap")) continue;
      const ts = /"ts":\s*"([^"]+)"/.exec(line)?.[1] ?? "";
      if (ts < sinceIso) continue;
      const host = /"msg":\s*"([a-z0-9.-]+)\//i.exec(line)?.[1]?.toLowerCase();
      if (!host) continue;
      const e = out.get(host) ?? { n: 0, last: "", pauseMin: PAUSE_MIN };
      e.n++;
      if (ts > e.last) {
        e.last = ts;
        const m = /not using it for ([0-9.]+) minutes?/.exec(line);
        e.pauseMin = m ? Number(m[1]) : PAUSE_MIN;
      }
      out.set(host, e);
    }
  }
  return out;
}

const g = globalThis as { __keyOverview?: { at: number; data: KeyOverview } };

export async function keyOverview(bots: BotProfile[], fresh = false): Promise<KeyOverview> {
  if (!fresh && g.__keyOverview && Date.now() - g.__keyOverview.at < 60_000) return g.__keyOverview.data;
  const day = localDay();
  const [files, catalogs, calls, keyTests, dahl, verify, tavily, events, services, terms, limits] = await Promise.all([
    readdir(/*turbopackIgnore: true*/ KEYS_DIR).catch(() => [] as string[]),
    Promise.all(bots.map(async (b) => ({ bot: b, cat: await providerCatalog(b).catch(() => null) }))),
    json<{ day?: string; counts?: Record<string, number>; usage?: Record<string, Record<string, number[]>>; health?: Record<string, Health> }>(path.join(SHARED, "model_calls.json"), {}),
    json<Record<string, KeyTest>>(path.join(SHARED, "key-tests.json"), {}),
    json<DahlKey>(path.join(SHARED, "dahl-key.json"), {}),
    json<Record<string, { at?: string; credits?: string; by?: string }>>(path.join(SHARED, "email-verify.json"), {}),
    json<Record<string, number>>(path.join(SHARED, "tavily-usage.json"), {}),
    limitEvents(bots),
    serviceStatuses(),
    json<Record<string, Terms>>(path.join(BOTS_DIR, "common-data", "provider-terms.json"), {}),
    json<Record<string, Limit>>(path.join(SHARED, "provider-limits.json"), {}),
  ]);
  const monthTokens = (calls as { month?: { month?: string; tokens?: Record<string, number> } }).month;
  // the Specs cell: an Arena snapshot (where an install keeps one), and 7 days of outcomes from the usage history (today live)
  const arena = ARENA_FILE ? ((await json<{ ours?: ArenaOurs[] }>(path.join(BOTS_DIR, ARENA_FILE), {})).ours ?? []) : [];
  const outcomes7: Record<string, Outcome> = {};
  const callsMonth: Record<string, number> = {};
  let outcomesHours: number | null = null;
  let usageDays: Record<string, EstimateDay> = {};
  const observed = await json<Record<string, Observed>>(path.join(SHARED, "provider-observed.json"), {});
  try {
    const h = await readHistory();
    const live = snapshot(calls as Parameters<typeof snapshot>[0], {});
    const days = live ? { ...h.days, [live.day]: mergeDay(h.days[live.day], live.usage) } : h.days;
    usageDays = days;
    const since = new Date(Date.now() - 6 * 86400e3).toISOString().slice(0, 10);
    const month = day.slice(0, 7);
    for (const [d, u] of Object.entries(days)) if (d.startsWith(month)) for (const [h, v] of Object.entries(u.hosts ?? {})) callsMonth[h] = (callsMonth[h] ?? 0) + (Number(v?.calls) || 0);
    const withOutcomes = Object.keys(days).filter((d) => d >= since && days[d].outcomes).sort();
    if (withOutcomes.length && withOutcomes[0] > since) {
      const f = days[withOutcomes[0]];
      const at = f.outcomesAt ?? f.firstAt ?? `${withOutcomes[0]}T00:00:00`;
      outcomesHours = Math.max(1, Math.round((Date.now() - Date.parse(at)) / 3600e3));
    }
    for (const [d, u] of Object.entries(days)) {
      if (d < since) continue;
      for (const [m, v] of Object.entries(u.outcomes ?? {})) {
        const o = outcomes7[m] ?? { ok: 0, fail: 0, empty: 0, refused: 0, lat: [] };
        outcomes7[m] = { ok: o.ok + v.ok, fail: o.fail + v.fail, empty: o.empty + v.empty, refused: o.refused + v.refused, lat: [...o.lat, ...v.lat] };
      }
    }
  } catch {
    /* no history yet: the 7 days are a dash */
  }
  const lanes = (calls as { lanes?: Record<string, Record<string, number>> }).lanes ?? {};
  const modelCalls: Record<string, number> = {};
  if (calls.day === day) for (const lane of Object.values(lanes)) for (const [k, v] of Object.entries(lane ?? {})) modelCalls[k] = (modelCalls[k] ?? 0) + (Number(v) || 0);
  const modelUse: Record<string, { calls: number; tokens: number }> = {};
  const bcm = (calls as { by_caller_model?: Record<string, Record<string, { calls?: number; tokens_in?: number; tokens_out?: number }>> }).by_caller_model;
  if (calls.day === day)
    for (const perModel of Object.values(bcm ?? {}))
      for (const [k, v] of Object.entries(perModel ?? {})) {
        const o = modelUse[k] ?? { calls: 0, tokens: 0 };
        modelUse[k] = { calls: o.calls + (Number(v?.calls) || 0), tokens: o.tokens + (Number(v?.tokens_in) || 0) + (Number(v?.tokens_out) || 0) };
      }

  const running = new Set<string>();
  await Promise.all(
    bots.map(async (b) => {
      const f = await flags(b).catch(() => [] as string[]);
      if (f.includes("STOP") || f.includes("PAUSE")) return;
      const pids = await agentPids(b.configPath, path.join(path.dirname(b.configPath), "workspace", "explorer.pid")).catch(() => [] as number[]);
      if (pids.length) running.add(b.name);
    }),
  );

  // Every model provider any bot knows, with the bots whose chain holds it and where.
  const models = new Map<string, { info: ProviderInfo; chains: { bot: string; pos: number }[] }>();
  for (const { bot, cat } of catalogs) {
    if (!cat) continue;
    for (const p of [...cat.chain, ...cat.known]) {
      const m = models.get(p.name) ?? { info: p, chains: [] };
      if (p.position && cat.chain.some((c) => c.name === p.name)) m.chains.push({ bot: bot.name, pos: p.position });
      models.set(p.name, m);
    }
  }
  const keyNames = new Set(files.filter((f) => /\.(key|json)$/.test(f)).map((f) => f.replace(/\.(key|json)$/, "")));
  const savedAt = new Map<string, string>();
  await Promise.all(files.filter((f) => /\.(key|json)$/.test(f)).map(async (f) => {
    const st = await stat(/*turbopackIgnore: true*/ path.join(KEYS_DIR, f)).catch(() => null);
    if (st) {
      const d = new Date(st.mtimeMs - new Date(st.mtimeMs).getTimezoneOffset() * 60_000);
      savedAt.set(f.replace(/\.(key|json)$/, ""), d.toISOString().slice(5, 16).replace("T", " "));
    }
  }));
  const usage = calls.day === day ? (calls.usage ?? {}) : {};
  const counts = calls.day === day ? (calls.counts ?? {}) : {}; // every call per host; usage[] has tokens for some only
  const svc = new Map(services.map((s) => [s.file.replace(/\.(key|json)$/, ""), s]));
  const now = Date.now();

  const rows: KeyRow[] = [];
  for (const [name, m] of models) {
    const host = ((m.info as ProviderInfo & { host?: string }).host ?? "").toLowerCase();
    const u = usage[host] ?? {};
    const callsToday = Math.max(counts[host] ?? 0, Object.values(u).reduce((a, v) => a + (v[0] ?? 0), 0));
    const tokensToday = Object.values(u).reduce((a, v) => a + (v[1] ?? 0) + (v[2] ?? 0), 0);
    const ev = events.get(host);
    const pausedNow = ev ? now - new Date(ev.last).getTime() < ev.pauseMin * 60000 : false;
    const hasKey = keyNames.has(name) || m.info.hasKey;
    const local = !keyNames.has(name) && noKeyHere(m.info, KEYS_DIR);
    const down = healthLine(calls.health?.[host], day, keyTests[name]);
    const live = m.chains.filter((c) => running.has(c.bot));
    const byPos = new Map<number, string[]>();
    for (const c of live) byPos.set(c.pos, [...(byPos.get(c.pos) ?? []), c.bot]);
    const allowance = host
      ? allowanceOf(host, terms[host] ?? null, limits, {
          callsToday, tokensToday, modelCalls, modelUse, callsMonth: callsMonth[host] ?? callsToday,
          tokensMonth: monthTokens?.month === day.slice(0, 7) ? Number(monthTokens.tokens?.[host] ?? 0) : 0,
        }, now, { chain: name, lastTest: keyTests[name] ? { ok: !!keyTests[name].ok, at: String(keyTests[name].at ?? "") } : null, pausedSince: pausedNow && ev ? ev.last : null })
      : undefined;
    if (allowance) allowance.estimate = estimateOf(allowance, observed[host], usageDays, day, { calls: callsToday, tokens: tokensToday });
    const termsModel = (terms[host]?.model ?? m.info.model ?? "").replace(/ \(.*$/, "").trim();
    const specs = host
      ? specsOf({ terms: terms[host] ?? null, planLines: allowance?.lines ?? [], model: m.info.model ?? "", host, slug: name, arena, lanes, ours7: outcomes7[`${host}/${termsModel}`] ?? null, ours7Hours: outcomesHours })
      : undefined;
    rows.push({
      name,
      allowance,
      specs,
      file: hasKey && !local ? `${name}.key` : null,
      local,
      kind: "AI model",
      testable: hasKey && !local,
      savedAt: savedAt.get(name) ?? null,
      usedBy: live.map((c) => c.bot),
      position: [...byPos.entries()].sort((a, b) => a[0] - b[0]).map(([pos, names]) => `${ordinal(pos)} for ${names.join(", ")}`).join("; "),
      stoppedBy: m.chains.filter((c) => !running.has(c.bot)).map((c) => c.bot),
      free: allowance?.lines.length ? allowance.lines.join(" · ") : (FREE[name] ?? (m.info.note || "")),
      paid: PAID.has(name),
      today: callsToday ? `${callsToday} calls${tokensToday ? `, ${tokensToday.toLocaleString()} tokens` : ""}` : "no calls today",
      callsToday,
      tokensToday,
      limitHits24h: ev?.n ?? 0,
      lastLimit: ev?.last ?? null,
      pauseMin: ev?.pauseMin ?? PAUSE_MIN,
      available: !hasKey ? "no key" : down && down.state !== "ready" ? down.state : (pausedNow ? "paused" : (ev?.n ?? 0) > 0 ? "limited" : live.length ? "ready" : "unused"),
      note: down && hasKey
        ? down.note
        : !hasKey
        ? local
          ? "Its placeholder file is missing, so the bots skip it"
          : "Known to the bots, but no key on this Mac"
        : PAID.has(name)
          ? "Paid per call: in no chain (no spending)"
          : live.length
            ? ""
            : m.chains.length
              ? "Only stopped bots list it"
              : local
                ? "In no bot's chain"
                : "Key on file, but in no bot's chain",
    });
    keyNames.delete(name);
  }

  // The keys that are not model providers (and any model key no bot knows yet).
  // Each verdict names the checker that gave it ("by"); none means QuickEmailVerification, the first in line.
  const checksAll = Object.values(verify).filter((v) => (v.at ?? "").startsWith(day));
  const byChecker = (who: string) => checksAll.filter((v) => (v.by ?? "quickemailverification") === who).length;
  const checksToday = checksAll.filter((v) => !v.by || v.by === "quickemailverification");
  // The newest verdict that carries QuickEmailVerification's remaining credits (cached or fallback ones do not).
  const latest = Object.values(verify)
    .filter((v) => v.credits !== undefined && v.credits !== null && v.credits !== "")
    .sort((a, b) => ((a.at ?? "") < (b.at ?? "") ? 1 : -1))[0];
  for (const name of keyNames) {
    const s = svc.get(name);
    // the page's own test of a key the bots do not call as a model, when it ran after the key was last saved
    const t = keyTests[name];
    const tested = t && CHECKABLE.has(name) && (!savedAt.get(name) || t.at.slice(5, 16).replace("T", " ") >= (savedAt.get(name) ?? "")) ? t : null;
    let today = "";
    let callsToday = 0;
    if (name === "quickemailverification") {
      callsToday = checksToday.length;
      today = `${callsToday} emails checked today${latest?.credits ? `, ${latest.credits} credits left` : ""}`;
    } else if (name === "tavily") {
      callsToday = tavily[day] ?? 0;
      today = `${callsToday} of 30 searches today`;
    } else if (name === "sniffmail") {
      callsToday = byChecker("sniffmail") + byChecker("basic");
      today = callsToday ? `${callsToday} checks today (backup)` : "backup only: used when the daily checks run out";
    } else if (name === "ezverify") {
      callsToday = byChecker("ezverify");
      today = callsToday ? `${callsToday} checks today (third in line)` : "third in line: used when the first two do not answer";
    } else today = "not used yet";
    const kind = SERVICE_KIND[name] ?? ((OWN_PREFIX_KINDS.find(([p]) => name.startsWith(p))?.[1] as KeyKind | undefined) ?? "Other");
    rows.push({
      name,
      file: files.find((f) => f.replace(/\.(key|json)$/, "") === name) ?? null,
      kind,
      usedBy: s ? [s.usedFor] : [],
      position: "",
      stoppedBy: [],
      free: FREE[name] ?? "",
      paid: PAID.has(name),
      today,
      callsToday,
      tokensToday: 0,
      limitHits24h: 0,
      lastLimit: null,
      pauseMin: PAUSE_MIN,
      available: name === "dahl" && dahlLine(dahl)?.broken ? "not working" : s ? (s.ok === null ? "on file" : s.ok ? (s.verified === false ? "on file" : "ready") : "not working") : tested ? (tested.ok ? "ready" : "not working") : "on file",
      note: (name === "dahl" ? dahlLine(dahl)?.note : undefined) ?? s?.detail ?? (tested ? `Test at ${tested.at.slice(5, 16).replace("T", " ")}: ${tested.message}` : NEW_KEY[name] ?? ""),
      testable: CHECKABLE.has(name),
      savedAt: savedAt.get(name) ?? null,
    });
  }

  // The local web search (SearXNG) has no key, but it is the bots' main way to find things: its 3-hourly check
  // (scripts/search_check.py, shared-state/search-health.json, which probes only SearXNG) is a row too -- how many
  // engines answered, which refused and why. No other search engine has usage data on this page, so none has a row.
  const sh = await json<{ checked_at?: string; ok?: boolean; results?: number; answered?: Record<string, number>; refused?: Record<string, string>; thin?: boolean; error?: string; down_since?: string }>(
    path.join(SHARED, "search-health.json"),
    {},
  );
  if (sh.checked_at) {
    const answered = Object.keys(sh.answered ?? {});
    const refused = Object.entries(sh.refused ?? {});
    rows.push({
      name: "local web search (SearXNG)",
      file: null,
      kind: "Search",
      usedBy: ["Every bot's searches (keyless engines on this Mac)"],
      position: "",
      stoppedBy: [],
      free: "keyless, no limit of ours",
      paid: false,
      today: sh.ok ? `${sh.results ?? 0} results on the last check, ${answered.length} engine${answered.length === 1 ? "" : "s"} answered` : "no results on the last check",
      callsToday: 0,
      tokensToday: 0,
      limitHits24h: refused.length,
      lastLimit: null,
      pauseMin: PAUSE_MIN,
      available: !sh.ok ? "not working" : sh.thin ? "limited" : "ready",
      note: [
        sh.ok ? "" : `${sh.error || "Search is down"}${sh.down_since ? ` (since ${sh.down_since.slice(0, 16).replace("T", " ")})` : ""}`,
        answered.length ? `Answered: ${answered.join(", ")}` : "",
        refused.length ? `Refused: ${refused.map(([e, why]) => `${e} (${why})`).join(", ")}` : "",
        `Checked ${sh.checked_at.slice(0, 16).replace("T", " ")}`,
      ]
        .filter(Boolean)
        .join(". "),
    });
  }

  const watchText = await readFile(/*turbopackIgnore: true*/ WATCH, "utf8").catch(() => "");
  const watch = watchText
    ? {
        date: /—\s*([0-9-]+(?: [0-9:]+)?)/.exec(watchText)?.[1] ?? "",
        changed: /changed:\s*(\d+)/.exec(watchText)?.[1] ?? "0",
        headline: [...watchText.matchAll(/^## (.+)$/gm)].map((m) => m[1]).slice(0, 6).join(", "),
      }
    : null;

  // ---- usage bars --------------------------------------------------------------------------------------------
  const next = (d: Date) => d.toISOString();
  const localMidnight = new Date(now);
  localMidnight.setHours(24, 0, 0, 0);
  const utcMidnight = new Date(now);
  utcMidnight.setUTCHours(24, 0, 0, 0);
  const monthStart = new Date(now);
  monthStart.setMonth(monthStart.getMonth() + 1, 1);
  monthStart.setHours(0, 0, 0, 0);
  const row = (n: string) => rows.find((r) => r.name === n);
  const usageBars: UsageBar[] = [];
  const qev = row("quickemailverification");
  if (qev?.file) {
    const left = latest?.credits !== undefined && latest?.at?.startsWith(day) ? Number(latest.credits) : null;
    const used = left !== null && Number.isFinite(left) ? Math.max(0, 100 - left) : checksToday.length;
    usageBars.push({ group: "Free quotas", other: true, label: "Email checks (QuickEmailVerification)", used, limit: 100, detail: `${used} of 100 today`, resetsAt: next(utcMidnight), resetNote: "daily, at midnight UTC" });
  }
  const tav = row("tavily");
  if (tav?.file) {
    usageBars.push({ group: "Free quotas", other: true, label: "Tavily searches today", used: tav.callsToday, limit: 30, detail: `${tav.callsToday} of 30 (the fleet's own cap)`, resetsAt: next(localMidnight), resetNote: "daily, at midnight here" });
    const m = /(\d+) of (\d+) credits/.exec(svc.get("tavily")?.detail ?? "");
    if (m) usageBars.push({ group: "Free quotas", other: true, label: "Tavily credits this month", used: Number(m[1]), limit: Number(m[2]), detail: `${m[1]} of ${m[2]} credits`, resetsAt: next(monthStart), resetNote: "monthly" });
  }
  for (const r of rows) {
    const a = r.allowance;
    if (!a || !r.file) continue;
    const words = a.limit ? `${a.used.toLocaleString()} of ${a.limit.toLocaleString()} ${a.unit} ${a.window}` : `${a.used.toLocaleString()} ${a.unit} ${a.window} · ${a.estimate ? `estimate: ${a.estimate.label}` : "no published limit"}`;
    usageBars.push({ group: "Free quotas", key: r.name, allowance: a, label: r.name, used: a.used, limit: a.limit, detail: words, resetsAt: a.resetsAt, resetNote: a.resetNote });
  }
  const byBot = calls.day === day ? ((calls as { by_bot?: Record<string, number> }).by_bot ?? {}) : {};
  const cfgs = await Promise.all(
    catalogs.map(async ({ bot }) => {
      let cfg: Map<string, unknown> | null = null;
      try {
        cfg = (await readConfig(bot.configPath)) as Map<string, unknown>;
      } catch {
        /* unreadable config */
      }
      const scope = String(cfg?.get("model.budget_scope") ?? "fleet");
      const weightRaw = cfg?.get("model.budget_weight");
      const weight = typeof weightRaw === "number" ? weightRaw : 1;
      const pool = Number(cfg?.get("model.fleet_token_budget") ?? 0);
      const own = Number(cfg?.get("model.daily_token_budget") ?? 0);
      const f = await flags(bot).catch(() => [] as string[]);
      const running = !f.includes("STOP") && !f.includes("PAUSE") && (await agentPids(bot.configPath, path.join(path.dirname(bot.configPath), "workspace", "explorer.pid")).catch(() => [])).length > 0;
      return { bot, scope, weight, pool, own, running, used: Number(byName(byBot, bot) ?? 0) };
    }),
  );
  const pooled = cfgs.filter((c) => c.scope === "active");
  const poolSize = Math.max(0, ...pooled.map((c) => c.pool));
  if (poolSize > 0) {
    const usedAll = Object.values(byBot).reduce((t, v) => t + Number(v || 0), 0);
    const left = Math.max(0, poolSize - usedAll);
    const sharers = pooled.filter((c) => c.running && c.weight > 0);
    const totalW = sharers.reduce((t, c) => t + c.weight, 0);
    usageBars.push({
      group: "Bot daily budgets",
      label: "Fleet token pool",
      used: usedAll,
      limit: poolSize,
      detail: `${usedAll.toLocaleString()} of ${poolSize.toLocaleString()} tokens · shared by ${sharers.map((c) => c.bot.name).join(", ") || "no running bot"}`,
      resetsAt: next(localMidnight),
      resetNote: "daily, at midnight here",
    });
    for (const c of pooled) {
      if (!c.used && !(c.running && c.weight > 0)) continue;
      const share = c.running && c.weight > 0 && totalW > 0 ? c.weight / totalW : 0;
      const allowance = c.used + share * left;
      usageBars.push({
        group: "Bot daily budgets",
        label: c.bot.name,
        sub: true,
        used: c.used,
        limit: c.weight > 0 && share > 0 ? Math.round(allowance) : null,
        detail:
          c.weight <= 0
            ? `${c.used.toLocaleString()} tokens from the pool · never paced`
            : share > 0
              ? `${c.used.toLocaleString()} of ${Math.round(allowance).toLocaleString()} · ${Math.round(share * 100)}% share (weight ${c.weight})`
              : `${c.used.toLocaleString()} tokens · not sharing now (${c.running ? "weight 0" : "stopped"})`,
        resetsAt: next(localMidnight),
        resetNote: "its allowance = its tokens today + its share of what is left in the pool",
        badge: c.weight <= 0 ? "no pacing" : share > 0 ? undefined : "stopped",
      });
    }
  }
  for (const c of cfgs.filter((x) => x.scope === "bot" && (x.own > 0 || x.used > 0))) {
    usageBars.push({
      group: "Bot daily budgets",
      label: c.bot.name,
      used: c.used,
      limit: c.own > 0 ? c.own : null,
      detail: c.own > 0 ? `${c.used.toLocaleString()} of ${c.own.toLocaleString()} tokens (its own cap)` : `${c.used.toLocaleString()} tokens, no cap`,
      resetsAt: next(localMidnight),
      resetNote: "daily, at midnight here",
    });
  }

  const order: Record<KeyRow["available"], number> = { "not working": 0, paused: 1, limited: 2, ready: 3, "on file": 4, unused: 5, "no key": 6 };
  rows.sort((a, b) => order[a.available] - order[b.available] || Number(a.paid) - Number(b.paid) || a.name.localeCompare(b.name));
  const users = await keyUsers(rows.filter((r) => r.file).map((r) => r.name), BOTS_DIR, CODE_ROOT, homedir()).catch(() => new Map<string, string[]>());
  for (const r of rows) if (r.file) r.liveUsers = users.get(r.name) ?? [];
  const fleetTokens = Object.values(calls.day === day ? ((calls as { by_bot?: Record<string, number> }).by_bot ?? {}) : {}).reduce((t, v) => t + Number(v || 0), 0);
  const data = { fleetTokens, rows, usage: usageBars, watch, generatedAt: new Date().toISOString() };
  g.__keyOverview = { at: Date.now(), data };
  return data;
}
