"use client";

import { useMemo, useState } from "react";
import { pastDay } from "@/lib/work-plan-rows";
import { filterWords } from "@/lib/past-board";
import { outcomeWord, searchOf, tookWords, triedWords, type PastAttempt, type PastPage, type PastQuery, type PastRow } from "@/lib/past-page";
import { usePoll } from "./hooks";
import { OutcomeMark } from "./pixel-text";
import Portrait from "./portrait";
import { PlaceholderRows } from "./placeholder-rows";
import { buttonClass } from "./ui";

const DONE = "#2f7d32";
const STUCK = "#b42318";
const INK = "#1a0d00";
const PORTRAIT = 56;

type Wire = PastPage & { family: string[] };

export function PastRows({ query, onClear }: { query: PastQuery; onClear: () => void }) {
  const search = searchOf(query);
  const first = usePoll<Wire>(`work-plan?part=past-page&offset=0${search.replace(/^\?/, "&")}`, 30000, { etag: true });
  // later pages, read on "More", kept for this query only
  const [more, setMore] = useState<{ search: string; rows: PastRow[] }>({ search: "", rows: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const extra = useMemo(() => (more.search === search ? more.rows : []), [more, search]);
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return [...(first.data?.rows ?? []), ...extra].filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true)));
  }, [first.data, extra]);
  if (!first.data) return first.error ? <p className="rounded-xl bg-sys-red/10 p-4 text-sm text-bad">{first.error}</p> : <PlaceholderRows rows={5} />;
  const { total, jobs } = first.data;
  const memberName = query.member ? (first.data.members.find((m) => m.slug === query.member)?.name ?? query.member) : "";
  const words = [filterWords(query), memberName, query.q && `"${query.q}"`].filter(Boolean).join(" · ");
  async function loadMore() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/work-plan?part=past-page&offset=${rows.length}${search.replace(/^\?/, "&")}`, { cache: "no-store" });
      const body = (await r.json()) as Wire & { error?: string };
      if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
      setMore({ search, rows: [...extra, ...body.rows] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const days: { day: string; rows: PastRow[] }[] = [];
  const now = new Date();
  for (const r of rows) {
    const day = pastDay(r.attempts[0]?.ended ?? null, now);
    const last = days.at(-1);
    if (last?.day === day) last.rows.push(r);
    else days.push({ day, rows: [r] });
  }
  return (
    <>
      {words ? (
        <p role="status" data-past-filter className="mb-3 flex flex-wrap items-center gap-2 text-sm text-ink">
          Showing {jobs} {jobs === 1 ? "job" : "jobs"} in {total} {total === 1 ? "row" : "rows"}: {words}
          <button type="button" onClick={onClear} className="pressable font-semibold text-accent underline underline-offset-2">
            Show all
          </button>
        </p>
      ) : null}
      {!rows.length ? <p className="text-sm text-muted">{words ? "No job matches this." : "No finished jobs yet."}</p> : null}
      <div className="space-y-4">
        {days.map((d) => (
          <section key={d.day}>
            <h3 className="mb-1 px-1 text-xs font-semibold text-muted">{d.day}</h3>
            <ol className="divide-y divide-line rounded-xl bg-panel px-3 sm:px-4">
              {d.rows.map((r) => (
                <Row key={r.key} r={r} open={open === r.key} onToggle={() => setOpen(open === r.key ? null : r.key)} />
              ))}
            </ol>
          </section>
        ))}
      </div>
      {error ? <p className="mt-2 text-xs text-bad">Could not read more: {error}</p> : null}
      {total > rows.length ? (
        <button type="button" onClick={() => void loadMore()} disabled={busy} className={`${buttonClass("plain", "sm")} mt-2`}>
          {busy ? "Reading…" : `More (${total - rows.length} older ${total - rows.length === 1 ? "row" : "rows"})`}
        </button>
      ) : rows.length ? (
        <p className="mt-2 px-1 text-xs text-muted">
          All {total} {total === 1 ? "row" : "rows"} shown ({jobs} {jobs === 1 ? "job" : "jobs"}).
        </p>
      ) : null}
    </>
  );
}

const when = (a: PastAttempt) => {
  const t = (s: string | null) => (s ? s.slice(11, 16) : "");
  return a.started && a.ended ? `${t(a.started)} to ${t(a.ended)}` : t(a.ended) || t(a.started) || "—";
};

function Outcome({ status }: { status: string }) {
  const color = status === "done" ? DONE : status === "stuck" ? STUCK : INK;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold" style={{ color }}>
      {status === "done" || status === "stuck" ? <OutcomeMark outcome={status} k={2} color={color} /> : null}
      {outcomeWord(status)}
    </span>
  );
}

function StepBar({ done, all }: { done: number; all: number }) {
  if (!all) return <span>no steps written</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-flex gap-[2px]" aria-hidden>
        {Array.from({ length: Math.min(all, 20) }, (_, i) => (
          <span key={i} className="h-2 w-2 border border-[#1a0d00]" style={{ background: i < done ? INK : "transparent" }} />
        ))}
      </span>
      {done} of {all} steps
    </span>
  );
}

function Row({ r, open, onToggle }: { r: PastRow; open: boolean; onToggle: () => void }) {
  const a = r.attempts[0];
  return (
    <li className="py-2.5" data-past-row={r.key}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full gap-3 text-left">
        {/* the member as the world draws it, head and shoulders: the top 16 of its 26 rows */}
        <span className="shrink-0 overflow-hidden" style={{ height: Math.round((PORTRAIT * 16) / 26) }} aria-hidden>
          <Portrait slug={r.slug} size={PORTRAIT} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-start gap-2">
            <span className="min-w-0 flex-1 text-sm break-words text-ink">
              <span className="font-semibold">{r.name}</span> · {r.task}
            </span>
            <Outcome status={a.status} />
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted tabular-nums">
            <StepBar done={a.stepsDone} all={a.stepsAll} />
            <span>{tookWords(a.activeMin)} active</span>
            <span>{when(a)}</span>
            {r.tries > 1 ? <span className="rounded-full border border-[#1a0d00] px-1.5 font-semibold text-ink">{triedWords(r)}</span> : null}
            {a.reason ? (
              <span className="rounded-full px-1.5 font-semibold text-white" style={{ background: STUCK }}>
                {a.reason}
              </span>
            ) : null}
          </span>
        </span>
      </button>
      {open ? (
        <div className="mt-2 space-y-2 pl-[calc(56px*24/26+0.75rem)] text-xs">
          {r.attempts.map((x, i) => (
            <Attempt key={`${x.started}|${x.ended}`} a={x} n={r.tries - i} of={r.tries} first={i === 0} />
          ))}
          {r.tries > r.attempts.length ? <p className="text-muted">and {r.tries - r.attempts.length} older attempts</p> : null}
        </div>
      ) : null}
    </li>
  );
}

/** One attempt: when, how it ended, its time and reason; its note and steps (the newest open, the rest a tap away). */
function Attempt({ a, n, of, first }: { a: PastAttempt; n: number; of: number; first: boolean }) {
  const head = (
    <span className="text-muted tabular-nums">
      {of > 1 ? `Attempt ${n} of ${of} · ` : ""}
      {(a.ended ?? a.started ?? "").slice(5, 10)} {when(a)} · {outcomeWord(a.status)} · {tookWords(a.activeMin)} active
      {a.reason ? ` · ${a.reason}` : a.status === "stuck" && a.closedBy === "bot" ? " · the member gave it up" : ""}
    </span>
  );
  const body = (
    <div className="mt-1 space-y-1">
      {a.note ? <p className="break-words text-muted">{a.note}</p> : null}
      {a.steps.map((st, i) => (
        <p key={i} className={`break-words ${st.done ? "text-ink" : "text-muted"}`}>
          {st.done ? "✓ " : "○ "}
          {st.text}
        </p>
      ))}
    </div>
  );
  if (first || of === 1)
    return (
      <div>
        {head}
        {body}
      </div>
    );
  return (
    <details>
      <summary className="cursor-pointer select-none">{head}</summary>
      {body}
    </details>
  );
}
