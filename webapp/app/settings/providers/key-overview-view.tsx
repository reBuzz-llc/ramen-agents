"use client";

import { useContext, useState } from "react";
import type { KeyOverview, KeyRow, UsageBar } from "@/lib/key-overview";
import { ago } from "@/lib/format";
import { allowancePct, estimateCaption, estimateHeader, resetWords, type Allowance } from "@/lib/provider-allowance";
import { keyPage, NEEDS_FIX } from "@/lib/key-pages";
import { sortOrder, sortValue } from "@/lib/sort-value";
import type { Verdict } from "@/lib/provider-finds";
import { markedStatus } from "@/lib/key-mark-status";
import { markTone, quickMark } from "@/lib/provider-models";
import KeyRowActions, { markFor, MarksContext } from "./key-row-actions";
import type { HandKey } from "@/lib/find-keys";
import { HandKeysPanel } from "./find-extras";
import { useNow, usePoll } from "../../hooks";
import { buttonClass, Icon, Panel, Spinner } from "../../ui";
import { LINES } from "@/lib/ext-team";
import { FREE_ONLY } from "@/lib/ext-keys";

const DOT: Record<KeyRow["available"], string> = {
  ready: "bg-sys-green",
  "on file": "bg-sys-blue",
  limited: "bg-sys-orange",
  paused: "bg-sys-red",
  "not working": "bg-sys-red",
  unused: "bg-sys-gray",
  "no key": "bg-sys-gray",
};
const LABEL: Record<KeyRow["available"], string> = {
  ready: "Ready",
  "on file": "On file (not tested)",
  limited: "Hit a limit today",
  paused: "Paused now",
  "not working": "Not working",
  unused: "Unused",
  "no key": "No key",
};

function resetsIn(iso: string | null, now: number): string {
  if (!iso || !now) return "";
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return "Resets now";
  const m = Math.round(ms / 60000);
  if (m < 1) return "Resets in under a minute";
  return `Resets in ${m < 60 ? `${m}m` : m < 48 * 60 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`}`;
}

const HATCH = { backgroundImage: "repeating-linear-gradient(135deg,currentColor 0 2px,transparent 2px 5px)" };

function AllowanceMeter({ a, label, now }: { a: Allowance; label: string; now: number }) {
  const pct = allowancePct(a);
  const est = !a.providerFull && a.estimate ? a.estimate : null;
  const fill = est ? Math.min(100, Math.max(0, est.pct)) : pct === null ? 0 : Math.min(100, Math.max(0, pct));
  const answers = !!a.oursOnly;
  const tone = a.providerFull ? "bg-sys-red" : answers ? "bg-sys-orange" : pct === null ? "bg-sys-gray" : pct >= 80 ? "bg-sys-red" : pct >= 50 ? "bg-sys-orange" : "bg-sys-gray";
  const hhmm = (iso: string) => iso.slice(11, 16);
  return (
    <div data-allowance={a.host}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-sm font-medium text-ink">{label}</span>
        <span className={`shrink-0 text-sm tabular-nums ${a.providerFull || (!answers && pct !== null && pct >= 80) ? "font-semibold text-bad" : answers ? "font-semibold text-sys-orange" : "text-ink/85"}`}>
          {a.providerFull ? "provider says full" : est ? estimateHeader(est) : pct === null ? "no published limit" : answers ? `${pct}% by our count` : `${pct}%`}
        </span>
      </div>
      <div className={`mt-1.5 overflow-hidden rounded-full ${est ? `h-2 ring-1 ring-inset ring-line ${answers ? "text-sys-orange" : "text-sys-gray"}` : "h-1.5 bg-fill-3"}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill} aria-label={est ? `${label}: share of our estimate, not the provider's limit` : `${label}: share of the provider's own limit`} data-estimate-bar={est ? est.kind : undefined}>
        <div className={`h-full rounded-full ${est ? "" : tone} transition-[width] duration-700`} style={est ? { width: `${fill}%`, ...HATCH } : { width: `${fill}%` }} />
      </div>
      <div className="mt-1 space-y-0.5 text-xs text-muted">
        <p>
          <span className="text-ink/85">Allowance:</span> {a.lines.length ? a.lines.join(" · ") : "not published"}{" "}
          {a.source ? (
            <a href={a.source.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
              source{a.source.checked ? ` · checked ${a.source.checked.slice(5)}` : ""}
            </a>
          ) : null}
          {!a.verified ? <span className="ml-1 rounded bg-fill-3 px-1 text-[11px]">unverified</span> : null}
        </p>
        {a.estimate ? (
          <p data-estimate={a.estimate.kind}>
            <span className="text-ink/85">Estimate (ours, not the provider&apos;s):</span> {a.estimate.label} ({a.estimate.basis}) · {a.estimate.today}
          </p>
        ) : null}
        <p className="tabular-nums">
          <span className="text-ink/85">Used:</span> {a.used.toLocaleString()} {a.unit} {a.window}{a.model ? ` on ${a.model}` : ""}
          {a.limit ? ` of ${a.limit.toLocaleString()}` : ""}
          {a.remaining ? ` · Remaining ${a.remaining.n.toLocaleString()} ${a.remaining.unit} (provider says, ${hhmm(a.remaining.at)})` : ""}
        </p>
        <p title={a.resetNote}>
          <span className="text-ink/85">Resets:</span> {a.resetsAt ? resetWords(a.resetsAt, now).replace(/^resets /, "") : a.resetNote.replace(/\s*\(.*$/, "")}
        </p>
        {a.note ? <p className="text-[11px] leading-snug">{a.note}</p> : null}
        {a.ours ? <p>{a.estimate?.ourCap ? `Our cap: ${a.estimate.ourCap}` : a.ours.text[0].toUpperCase() + a.ours.text.slice(1)}{a.ours.reached && !a.oursOnly ? " · reached today" : ""}</p> : null}
        {a.oursOnly ? (
          <p data-ours-only className="font-medium text-sys-orange">
            Our cap reached; the provider still answers (Test {hhmm(a.oursOnly.at)})
            {a.proposal ? (
              <>
                {" · "}
                <span id={`raise-${a.host}`} title={a.proposal.why} className="underline decoration-dotted">
                  {a.proposal.text}
                </span>
              </>
            ) : null}
          </p>
        ) : a.proposal ? (
          <p id={`raise-${a.host}`} title={a.proposal.why}>
            {a.proposal.text[0].toUpperCase() + a.proposal.text.slice(1)} ({LINES.waiting})
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Meter({ bar, now }: { bar: UsageBar; now: number }) {
  if (bar.allowance) return <AllowanceMeter a={bar.allowance} label={bar.label} now={now} />;
  const pct = bar.limit ? Math.round((bar.used / bar.limit) * 100) : null;
  const fill = pct === null ? 0 : Math.min(100, Math.max(0, pct));
  const tone = bar.badge === "Paused" ? "bg-sys-red" : bar.badge ? "bg-sys-gray" : pct === null ? "bg-sys-gray" : pct >= 80 ? "bg-sys-red" : pct >= 50 ? "bg-sys-orange" : "bg-sys-gray";
  return (
    <div className={bar.sub ? "border-l-2 border-line pl-3" : ""}>
      <div className="flex items-baseline justify-between gap-3">
        <span className={`min-w-0 truncate text-sm ${bar.sub ? "text-ink/85" : "font-medium text-ink"}`}>{bar.label}</span>
        <span className={`shrink-0 text-sm tabular-nums ${pct !== null && pct >= 80 ? "font-semibold text-bad" : "text-ink/85"}`}>{bar.badge ?? (pct === null ? "no cap" : `${pct}%`)}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-fill-3" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill} aria-label={bar.label}>
        <div className={`h-full rounded-full ${tone} transition-[width] duration-700`} style={{ width: `${fill}%` }} />
      </div>
      <p className="mt-1 flex flex-wrap justify-between gap-x-3 text-xs text-muted">
        <span title={bar.resetNote}>{bar.badge === "Paused" ? resetsIn(bar.resetsAt, now).replace("Resets", "Back") : resetsIn(bar.resetsAt, now)}</span>
        <span className="tabular-nums">{bar.detail}</span>
      </p>
    </div>
  );
}

// Which usage meter belongs to which key, so the All keys table can draw the same bar.
const QUOTA_OF: Record<string, (label: string) => boolean> = {
  quickemailverification: (l) => l.startsWith("Email checks"),
  tavily: (l) => l === "Tavily searches today",
  groq: (l) => l.startsWith("Groq tokens"),
  openrouter: (l) => l.startsWith("OpenRouter"),
};

/** The Today cell of a key: its words, then a bar -- against its free limit when one is known (grey, orange from
 * half, red from 80 %, as in the meters above), otherwise its share of the fleet's model calls today (blue). */
function TodayBar({ row, bars, totalCalls }: { row: KeyRow; bars: UsageBar[]; totalCalls: number }) {
  const quota = bars.find((b) => b.key === row.name) ?? bars.find((b) => QUOTA_OF[row.name]?.(b.label)) ?? bars.find((b) => b.badge && b.label.startsWith(`${row.name} `));
  let fill = 0;
  let tone = "bg-sys-blue/70";
  let caption = "";
  const a = quota?.allowance;
  const est = a && !a.providerFull ? (a.estimate ?? null) : null;
  if (a) {
    const pct = allowancePct(a);
    fill = est ? Math.min(100, est.pct) : pct === null ? 0 : Math.min(100, pct);
    tone = est ? "" : a.providerFull ? "bg-sys-red" : a.oursOnly ? "bg-sys-orange" : pct !== null && pct >= 80 ? "bg-sys-red" : pct !== null && pct >= 50 ? "bg-sys-orange" : "bg-sys-gray";
    caption = a.providerFull
      ? "the provider says its limit is reached"
      : a.oursOnly
        ? `our cap reached; the provider still answers (Test ${a.oursOnly.at.slice(11, 16)})`
        : est
          ? estimateCaption(est)
        : pct === null
          ? a.lines.length ? "" : "no published limit"
          : `${pct}% of its free limit`;
  } else if (quota?.badge) {
    fill = 100;
    tone = "bg-sys-red";
    caption = "paused";
  } else if (quota && quota.limit) {
    const pct = Math.round((quota.used / quota.limit) * 100);
    fill = Math.min(100, pct);
    tone = pct >= 80 ? "bg-sys-red" : pct >= 50 ? "bg-sys-orange" : "bg-sys-gray";
    // A provider that refused every try shows 0 calls but limit hits: say so, not "0% used".
    caption = quota.used === 0 && row.limitHits24h > 0 ? "refused before any call counted" : `${pct}% of its free limit`;
  } else if (row.kind === "AI model" && totalCalls > 0) {
    fill = Math.round((row.callsToday / totalCalls) * 100);
    caption = row.callsToday ? `${fill}% of today's model calls` : "";
  }
  return (
    <div className="min-w-0">
      <span className="block text-ink/85">{row.today}</span>
      {quota || (row.kind === "AI model" && totalCalls > 0) ? (
        <>
          <div className={`mt-1.5 overflow-hidden rounded-full ${est ? `h-2 ring-1 ring-inset ring-line ${a?.oursOnly ? "text-sys-orange" : "text-sys-gray"}` : "h-1.5 bg-fill-3"}`} data-estimate-bar={est ? est.kind : undefined}>
            <div className={`h-full rounded-full ${tone} transition-[width] duration-700`} style={est ? { width: `${fill}%`, ...HATCH } : { width: `${fill}%` }} />
          </div>
          {caption ? <span className="mt-0.5 block text-[11px] text-muted">{caption}</span> : null}
        </>
      ) : null}
    </div>
  );
}

const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n.toLocaleString());

function shortPosition(position: string): string {
  return position
    .split("; ")
    .map((part) => {
      const m = /^(\S+) for (.+)$/.exec(part);
      if (!m) return part;
      const names = m[2].split(", ");
      return names.length >= 3 ? `${m[1]} for ${names.length} bots` : part;
    })
    .join(" · ");
}

function StatusLine({ row }: { row: KeyRow }) {
  const { marks } = useContext(MarksContext);
  const mark = markFor(row.name, marks);
  const marked = markedStatus(row.available, mark?.verdict);
  const label = marked?.label ?? LABEL[row.available];
  const markDot = mark && markTone(mark.verdict, quickMark(mark)) === "bad" ? "bg-sys-red" : "bg-sys-orange";
  return (
    <>
      <span className="flex items-center gap-1.5 whitespace-nowrap" data-status={label}>
        <span className={`h-2 w-2 shrink-0 rounded-full ${marked ? markDot : DOT[row.available]}`} role="img" aria-label={label} />
        {label}
      </span>
      {marked ? <span className="block text-xs text-muted">{marked.second}</span> : null}
    </>
  );
}

function FixLine({ row: r }: { row: KeyRow }) {
  const { marks } = useContext(MarksContext);
  if (!(NEEDS_FIX as readonly string[]).includes(r.available) || (FREE_ONLY && r.paid)) return null;
  if (r.available === "no key" && markedStatus(r.available, markFor(r.name, marks)?.verdict)) return null;
  const page = keyPage(r.name);
  const file = `common-data/keys/${r.file ?? `${r.name}.key`}`;
  const refused = r.available === "no key" || (r.available === "not working" && /\b(401|403)\b|reject|invalid|unauthori[sz]ed|refused/i.test(r.note));
  if (r.available === "not working" && !refused)
    return <span className="mt-1 block text-xs break-words text-ink">Press Test: if it passes, the key is fine and the provider was only busy; the bots clear this on their next good call.</span>;
  return (
    <span className="mt-1 block text-xs break-words text-ink">
      {page ? (
        <>
          {refused ? "Fix: make a new key at " : "Check the plan at "}
          <a href={page.url} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline">
            {page.host}
          </a>
          {refused ? (
            <>
              , then save it as <code className="break-all">{file}</code>
            </>
          ) : null}
        </>
      ) : refused ? (
        <>
          Fix: save a working key as <code className="break-all">{file}</code>
        </>
      ) : null}
    </span>
  );
}

function SpecsCell({ r, now }: { r: KeyRow; now: number }) {
  const s = r.specs!;
  const a = r.allowance;
  const reset = a?.resetsAt ? resetWords(a.resetsAt, now).replace(/^resets /, "") : a?.resetNote && a.resetNote !== "reset not known" ? a.resetNote.replace(/ \(.*$/, "") : "—";
  const more = [`Fit: ${s.fit}`, `Our ${s.ours7Span}: ${s.ours7}`, `Data: ${s.training ? (s.training.mayTrain ? "may train on prompts" : "does not train on prompts") : "—"}`].join("\n");
  return (
    <details className="group min-w-0" data-specs={r.name}>
      <summary className="cursor-pointer list-none space-y-0.5 text-xs text-muted [&>span]:truncate" title={`Plan: ${s.plan}\nResets: ${reset}\nModel: ${s.model}${s.context !== "—" ? ` · ${s.context}` : ""}\n${s.arena}${s.lane ? ` · ${s.lane}` : ""}\n${more}`}>
        <span className="block">
          <span className="text-ink/85">Plan:</span> {s.plan}
          {!s.planVerified ? <span className="ml-1 rounded bg-fill-3 px-1 text-[11px]">unverified</span> : null}
        </span>
        <span className="block">
          <span className="text-ink/85">Resets:</span> {reset}
        </span>
        <span className="block">
          <span className="text-ink/85">Model:</span> {s.model}
          {s.context !== "—" ? ` · ${s.context}` : ""}
        </span>
        <span className="block">
          {s.training?.mayTrain ? (
            <span className="mr-1 rounded bg-sys-orange/15 px-1 text-[11px] font-semibold text-sys-orange" title="The provider may train on prompts: not for client data">
              may train
            </span>
          ) : null}
          {s.arena}
          {s.lane ? ` · ${s.lane}` : ""}
        </span>
      </summary>
      <span className="mt-1 block space-y-0.5 rounded-md bg-fill-3 px-2 py-1 text-xs text-ink/85">
        <span className="block">Fit: {s.fit}</span>
        <span className="block">
          Our {s.ours7Span}: {s.ours7}
        </span>
        <span className="block">
          Data:{" "}
          {s.training ? (
            s.training.url ? (
              <a href={s.training.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                {s.training.mayTrain ? "may train on prompts" : "does not train on prompts"}
              </a>
            ) : s.training.mayTrain ? "may train on prompts" : "does not train on prompts"
          ) : "—"}
        </span>
      </span>
    </details>
  );
}

const AI_GRID = "md:grid-cols-[minmax(0,9fr)_minmax(0,36fr)_minmax(0,36fr)_minmax(0,14fr)_minmax(0,5fr)]";
const OTHER_GRID = "md:grid-cols-[minmax(0,10rem)_minmax(0,13rem)_minmax(0,1fr)_minmax(0,17rem)_4.5rem]";

/** One key as a row that fits the panel: on a wide screen five columns (key and who uses it, status, today, free limit,
 *  limit hits), on a phone stacked; no sideways scroll. */
function KeyLine({ row: r, bars, totalCalls, now, ai = false }: { row: KeyRow; bars: UsageBar[]; totalCalls: number; now: number; ai?: boolean }) {
  const used = r.position ? shortPosition(r.position) : r.usedBy.join(", ");
  const full = [r.position || r.usedBy.join(", "), r.stoppedBy?.length ? `stopped: ${r.stoppedBy.join(", ")}` : ""].filter(Boolean).join(" · ");
  const users = r.liveUsers?.length ? `Used by: ${r.liveUsers.join("; ")}. Deleting stops them, so Delete is off for this key.` : "";
  return (
    <li data-key-row={r.name} className={`grid grid-cols-1 gap-x-4 gap-y-1.5 py-3 text-sm ${ai ? AI_GRID : OTHER_GRID}`}>
      <div className="min-w-0">
        {keyPage(r.name) ? (
          <a href={keyPage(r.name)!.url} target="_blank" rel="noopener noreferrer" className="block font-semibold [overflow-wrap:anywhere] text-ink underline decoration-line underline-offset-2 hover:text-accent"
             title={`Make or replace the key at ${keyPage(r.name)!.host}`}>
            {r.name} ↗
          </a>
        ) : (
          <span className="block font-semibold [overflow-wrap:anywhere] text-ink">{r.name}</span>
        )}
        <span className="block text-xs text-muted">
          {r.kind}
          {r.paid ? " · paid" : ""}
        </span>
      </div>
      <div className={`min-w-0 ${ai && (used || users) ? "md:grid md:grid-cols-2 md:gap-x-3" : ""}`}>
        <div className="min-w-0">
          <StatusLine row={r} />
          {!ai && used ? (
            <span className="mt-0.5 line-clamp-3 text-xs break-words text-muted" title={full}>
              Used by {used}
            </span>
          ) : null}
          {r.note ? (
            <span className="mt-0.5 line-clamp-2 text-xs break-words text-muted" title={r.note}>
              {r.note}
            </span>
          ) : null}
          <FixLine row={r} />
        </div>
        {ai && (used || users) ? (
          <div className="min-w-0 space-y-0.5">
            {used ? (
              <span className="mt-0.5 line-clamp-3 text-xs break-words text-muted md:mt-0" title={full}>
                Used by {used}
              </span>
            ) : null}
            {users ? (
              <span className="line-clamp-3 text-xs break-words text-muted" title={users}>
                {users}
              </span>
            ) : null}
          </div>
        ) : !ai && users ? (
          <span className="mt-0.5 line-clamp-3 text-xs break-words text-muted" title={users}>
            {users}
          </span>
        ) : null}
      </div>
      <div className={`min-w-0 text-xs ${ai ? "md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:items-start md:gap-x-3" : ""}`}>
        <TodayBar row={r} bars={bars} totalCalls={totalCalls} />
        {r.file || r.available !== "no key" ? <KeyRowActions name={r.name} kind={r.kind} testable={!!r.testable} file={r.file} savedAt={r.savedAt ?? null} liveUsers={r.liveUsers ?? []} showUsers={false} /> : <KeyRowActions name={r.name} kind={r.kind} addOnly />}
      </div>
      {r.specs ? (
        <div className="min-w-0">
          <span className="text-xs text-muted md:hidden">Specs: </span>
          <SpecsCell r={r} now={now} />
        </div>
      ) : (
        <div className="min-w-0 text-xs break-words text-muted">
          <span className="text-muted md:hidden">Free limit: </span>
          {r.free || "–"}
        </div>
      )}
      <div className="text-xs tabular-nums md:text-right">
        <span className="text-muted md:hidden">Limit hits, 24 h: </span>
        {r.limitHits24h ? (
          <span className="text-sys-orange" title={r.lastLimit ? `last ${ago(r.lastLimit, now)}` : undefined}>
            {r.limitHits24h}
            <span className="block text-[11px]">{r.lastLimit ? ago(r.lastLimit, now) : ""}</span>
          </span>
        ) : (
          <span className="text-muted">0</span>
        )}
      </div>
    </li>
  );
}

const KEY_COLS: { label: string; value: (r: KeyRow) => string | number; right?: boolean }[] = [
  { label: "Key", value: (r) => r.name },
  { label: "Status · used by", value: (r) => r.available },
  { label: "Today", value: (r) => r.tokensToday || r.callsToday },
  { label: "Free limit", value: (r) => r.free },
  { label: "Limit hits, 24 h", value: (r) => r.limitHits24h, right: true },
];
const colLabel = (c: (typeof KEY_COLS)[number], ai: boolean) => (ai && c.label === "Free limit" ? "Specs" : c.label);

function KeyGroup({ title, rows, empty, bars, totalCalls, now, ai = false }: { title: string; rows: KeyRow[]; empty?: string; bars: UsageBar[]; totalCalls: number; now: number; ai?: boolean }) {
  const [sort, setSort] = useState<{ col: number; dir: "asc" | "desc" } | null>(null);
  if (!rows.length && !empty) return null;
  const click = (col: number) => setSort((s) => (!s || s.col !== col ? { col, dir: "asc" } : s.dir === "asc" ? { col, dir: "desc" } : null));
  const shown = sort ? sortOrder(rows.map((r) => sortValue(KEY_COLS[sort.col].value(r))), sort.dir).map((i) => rows[i]) : rows;
  return (
    <section className="mt-4 first:mt-0">
      <h3 className="flex flex-wrap items-baseline gap-2 text-sm font-semibold text-ink">
        {title} <span className="text-xs font-normal text-muted tabular-nums">{rows.length}</span>
        {rows.length > 1 ? (
          <select
            aria-label={`Sort ${title}`}
            value={sort ? `${sort.col}-${sort.dir}` : ""}
            onChange={(e) => setSort(e.target.value ? { col: Number(e.target.value.split("-")[0]), dir: e.target.value.split("-")[1] as "asc" | "desc" } : null)}
            className="ml-auto rounded-md bg-fill-3 px-2 py-1 text-base font-normal text-ink sm:text-xs md:hidden"
          >
            <option value="">Page order</option>
            {KEY_COLS.flatMap((c, i) => [
              <option key={`${i}-asc`} value={`${i}-asc`}>{colLabel(c, ai)} ↑</option>,
              <option key={`${i}-desc`} value={`${i}-desc`}>{colLabel(c, ai)} ↓</option>,
            ])}
          </select>
        ) : null}
      </h3>
      {rows.length ? (
        <>
          <div role="row" className={`mt-1 hidden gap-x-4 border-b border-line pb-1 text-xs text-muted md:grid ${ai ? AI_GRID : OTHER_GRID}`}>
            {KEY_COLS.map((c, i) => {
              const on = sort?.col === i;
              return (
                <span key={c.label} role="columnheader" aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"} className={c.right ? "text-right" : ""}>
                  <button type="button" onClick={() => click(i)} className="inline-flex items-center gap-1 hover:text-ink" title="Sort by this column">
                    {colLabel(c, ai)}
                    <span aria-hidden className={`text-[10px] ${on ? "text-ink" : "text-muted/60"}`}>{on ? (sort!.dir === "asc" ? "▲" : "▼") : "↕"}</span>
                  </button>
                </span>
              );
            })}
          </div>
          <ul className="divide-y divide-line">
            {shown.map((r) => (
              <KeyLine key={r.name} row={r} bars={bars} totalCalls={totalCalls} now={now} ai={ai} />
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}

/** Keys on file nobody has tried, and keys not in use: one short line each. */
function IdleList({ rows }: { rows: KeyRow[] }) {
  return (
    <ul className="mt-2 divide-y divide-line">
      {rows.map((r) => (
        <li key={r.name} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5 text-xs">
          {keyPage(r.name) ? (
            <a href={keyPage(r.name)!.url} target="_blank" rel="noopener noreferrer" className="w-36 shrink-0 font-semibold text-ink underline decoration-line underline-offset-2 hover:text-accent"
               title={`Make or replace the key at ${keyPage(r.name)!.host}`}>
              {r.name} ↗
            </a>
          ) : (
            <span className="w-36 shrink-0 font-semibold text-ink">{r.name}</span>
          )}
          <span className="w-20 shrink-0 text-muted">{r.kind}</span>
          <span className="min-w-0 flex-1 break-words text-muted">{r.note || r.free || "–"}</span>
          <div className="w-full">
            {r.file ? (
              <KeyRowActions name={r.name} kind={r.kind} testable={!!r.testable} file={r.file} savedAt={r.savedAt ?? null} liveUsers={r.liveUsers ?? []} />
            ) : (
              <KeyRowActions name={r.name} kind={r.kind} addOnly />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

type UsageSort = "used" | "name" | "resets";
const USAGE_SHOWN = 6;

/** The bars as units: a bar and the bots drawn under it (sub) stay together when sorted. */
function usageUnits(list: UsageBar[]): UsageBar[][] {
  const units: UsageBar[][] = [];
  for (const b of list) {
    if (b.sub && units.length) units[units.length - 1].push(b);
    else units.push([b]);
  }
  return units;
}
const usedShare = (b: UsageBar) => (b.limit ? b.used / b.limit : -1);

function UsagePanel({ bars, now }: { bars: UsageBar[]; now: number }) {
  const [sort, setSort] = useState<UsageSort>("used");
  const [all, setAll] = useState<Record<string, boolean>>({});
  const groups = (["Free quotas", "Bot daily budgets"] as const).filter((g) => bars.some((b) => b.group === g));
  const order = (units: UsageBar[][]) =>
    [...units].sort((x, y) => {
      const a = x[0], b = y[0];
      if (sort === "name") return a.label.localeCompare(b.label);
      if (sort === "resets") return (a.resetsAt ?? "9999").localeCompare(b.resetsAt ?? "9999") || a.label.localeCompare(b.label);
      return usedShare(b) - usedShare(a) || a.label.localeCompare(b.label);
    });
  return (
    <section className="space-y-5">
      {groups.map((g) => {
        const units = order(usageUnits(bars.filter((b) => b.group === g)));
        if (!units.length) return null;
        const open = all[g] || units.length <= USAGE_SHOWN;
        const shown = open ? units : units.slice(0, USAGE_SHOWN);
        return (
          <div key={g} className="rounded-xl bg-panel px-4 pt-3.5 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">{g === "Free quotas" ? "Usage" : "Token budget"}</h2>
              <label className="flex items-center gap-1.5 text-xs text-muted">
                Sort
                <select value={sort} onChange={(e) => setSort(e.target.value as UsageSort)} className="rounded-md bg-fill-3 px-2 py-1 text-base text-ink sm:text-xs">
                  <option value="used">Most used first</option>
                  <option value="name">Name</option>
                  <option value="resets">Resets soonest</option>
                </select>
              </label>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
              {shown.map((u) => (
                <div key={u[0].label} className="space-y-3">
                  {u.map((b) => (
                    <Meter key={b.label} bar={b} now={now} />
                  ))}
                </div>
              ))}
            </div>
            {units.length > USAGE_SHOWN ? (
              <button type="button" onClick={() => setAll((m) => ({ ...m, [g]: !open }))} className="mt-3 text-xs font-semibold text-accent hover:underline" aria-expanded={open}>
                {open ? "Show fewer" : `Show all ${units.length}`}
              </button>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

/** Every key in one view: availability, today's usage, free limit and where it sits in the bots' chains. */
export default function KeyOverviewView({ scope = "ai" }: { scope?: "ai" | "other" }) {
  const feed = usePoll<KeyOverview>("key-overview", 60000);
  const finds = usePoll<{ decided: Verdict[]; handKeys?: HandKey[] | null; finds?: { slug: string; name: string; onFile: { slug: string } | null; declined?: unknown }[] }>("provider-finds", 5 * 60_000);
  const [fresh, setFresh] = useState<KeyOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(60000);
  const data = fresh ?? feed.data;

  async function refresh() {
    setBusy(true);
    try {
      const r = await fetch("/api/key-overview?fresh=1", { cache: "no-store" });
      if (r.ok) setFresh((await r.json()) as KeyOverview);
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return feed.error ? (
      <p className="rounded-xl bg-sys-red/10 p-4 text-sm text-bad">{feed.error}</p>
    ) : (
      <p className="flex items-center gap-2 text-sm text-muted">
        <Spinner /> Reading keys, logs and usage…
      </p>
    );
  }
  const ai = scope === "ai";
  const rows = data.rows.filter((r) => (r.kind === "AI model") === ai);
  const bars = (data.usage ?? []).filter((b) => (ai ? !b.other : !!b.other));
  const attention = rows.filter((r) => r.available === "not working" || r.available === "limited" || r.available === "paused");
  const marks = finds.data?.decided ?? [];
  const isMarked = (r: KeyRow) => !!markedStatus(r.available, markFor(r.name, marks)?.verdict);
  const markedOut = rows.filter(isMarked);
  const idle = rows.filter((r) => r.available === "unused" || (r.available === "no key" && !isMarked(r)));
  const working = rows.filter((r) => r.available === "ready" && !isMarked(r));
  const onFile = rows.filter((r) => r.available === "on file" && !isMarked(r));
  const totalCalls = rows.filter((r) => r.kind === "AI model").reduce((t, r) => t + r.callsToday, 0);
  const count = (a: KeyRow["available"][]) => rows.filter((r) => a.includes(r.available)).length;
  const tokens = data.fleetTokens ?? rows.reduce((t, r) => t + r.tokensToday, 0); // the same count as the token pool
  const tiles = [
    { label: ai ? "AI model keys on this Mac" : "Other keys on this Mac", value: rows.filter((r) => r.file).length, tone: "text-ink" },
    { label: "Ready", value: working.length + onFile.length, tone: "text-good" },
    { label: "Limited or paused today", value: count(["limited", "paused"]), tone: "text-sys-orange" },
    { label: "Not working", value: count(["not working"]), tone: "text-bad" },
    ...(ai ? [{ label: "Fleet tokens today", value: compact(tokens), title: tokens.toLocaleString(), tone: "text-ink" }] : []),
  ];

  return (
    <MarksContext.Provider value={{ marks: finds.data?.decided ?? [], reload: finds.reload, tested: () => void refresh() }}>
    <div className="space-y-5">
      {bars.length ? <UsagePanel bars={bars} now={now} /> : null}
      <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${ai ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
        {tiles.map((t) => (
          <div key={t.label} className="min-w-0 rounded-xl bg-panel px-4 py-3" title={"title" in t ? t.title : undefined}>
            <p className="truncate text-xs text-muted">{t.label}</p>
            <p className={`mt-0.5 truncate text-2xl font-bold tabular-nums ${t.tone}`}>{t.value}</p>
          </div>
        ))}
      </div>

      <Panel
        title={ai ? "AI model keys" : "Other keys"}
        hint={
          ai
            ? "The model providers behind the agents. Availability from the bots' own logs (a provider that hits its rate limit or daily cap is skipped for the time the engine sets: 15 minutes, an hour for OpenRouter) and your tests. Usage is every bot's, today."
            : "Search, email checks, storage, hosting, sign-in and the portal's and the world's own keys: everything that is not an AI model. Availability from the services' free checks and your tests."
        }
        aside={
          <button type="button" onClick={() => void refresh()} disabled={busy} className={buttonClass("plain", "sm")}>
            {busy ? <Spinner small /> : <Icon name="arrow-clockwise" className="h-3.5 w-3.5" />} Refresh
          </button>
        }
      >
        <KeyGroup title="Needs attention" rows={attention} empty="Nothing: every key in use answers." bars={bars} totalCalls={totalCalls} now={now} ai={ai} />
        <KeyGroup title="Working" rows={working} bars={bars} totalCalls={totalCalls} now={now} ai={ai} />
        <KeyGroup title="Marked unusable or declined" rows={markedOut} bars={bars} totalCalls={totalCalls} now={now} ai={ai} />
        {onFile.length ? (
          <details className="mt-4 border-t border-line pt-3">
            <summary className="cursor-pointer text-sm font-semibold text-muted">On file, not tested ({onFile.length})</summary>
            <IdleList rows={onFile} />
          </details>
        ) : null}
        {idle.length ? (
          <details className="mt-3 border-t border-line pt-3">
            <summary className="cursor-pointer text-sm font-semibold text-muted">Not in use ({idle.length})</summary>
            <IdleList rows={idle} />
          </details>
        ) : null}
      </Panel>

      {ai ? null : (
        <HandKeysPanel
          keys={finds.data?.handKeys}
          finds={(finds.data?.finds ?? []).filter((f) => !f.declined && f.onFile?.slug !== f.slug).map((f) => ({ slug: f.slug, name: f.name }))}
          onDone={() => {
            void finds.reload();
            void refresh();
          }}
        />
      )}

      {ai && data.watch ? (
        <p className="text-xs text-muted">
          Free-terms watch, {data.watch.date}
          {now ? ` (${ago(data.watch.date.replace(" ", "T"), now)})` : ""}: {data.watch.changed} provider page{data.watch.changed === "1" ? "" : "s"} changed
          {data.watch.headline ? ` (${data.watch.headline})` : ""}. Full report: common-data/provider-watch-report.md.
        </p>
      ) : null}
    </div>
    </MarksContext.Provider>
  );
}
