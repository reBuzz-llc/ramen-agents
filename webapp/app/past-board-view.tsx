"use client";

import { hoursWords, type PastBoard, type PastFilter, type When, type Window } from "@/lib/past-board";
import { OutcomeMark, PixelText } from "./pixel-text";

// The scene's palette (the world's bulletin board): ink on paper, the brand orange for what is picked.
const INK = "#1a0d00";
const DONE = "#2f7d32";
const STUCK = "#b42318";
const PANEL = "rounded-lg border-4 border-[#1a0d00] bg-[#fffaf0] p-3 text-[#1a0d00] shadow-[0_3px_0_#1a0d00]";
const PICKED = "outline outline-2 outline-offset-2 outline-[#ff6600]";

const same = (a: PastFilter, b: PastFilter) => a.when === b.when && a.outcome === b.outcome && a.reason === b.reason;

export function PastBoardView({ board, filter, onFilter }: { board: PastBoard | null; filter: PastFilter; onFilter: (f: PastFilter) => void }) {
  if (!board) return <div className="mb-5 min-h-[15rem]" aria-hidden />;
  return (
    <div data-past-board className="mb-5 grid gap-4 md:grid-cols-2">
      <Panel title="Today" when="today" w={board.today} filter={filter} onFilter={onFilter} />
      <Panel title="Last 7 days" when="week" w={board.week} filter={filter} onFilter={onFilter} />
    </div>
  );
}

function Panel({ title, when, w, filter, onFilter }: { title: string; when: When; w: Window; filter: PastFilter; onFilter: (f: PastFilter) => void }) {
  const all = w.done + w.stuck;
  const pick = (f: PastFilter) => onFilter(same(f, filter) ? { when: "", outcome: "", reason: "" } : f);
  const btn = (f: PastFilter) => `pressable rounded-md text-left ${same(f, filter) ? PICKED : ""}`;
  const done: PastFilter = { when, outcome: "done", reason: "" };
  const stuck: PastFilter = { when, outcome: "stuck", reason: "" };
  const any: PastFilter = { when, outcome: "", reason: "" };
  return (
    <section className={PANEL} aria-label={title}>
      <h2 className="mb-2">
        <PixelText text={title} k={2} color={INK} />
      </h2>
      {all ? (
        <>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <button type="button" onClick={() => pick(done)} aria-pressed={same(done, filter)} className={btn(done)} title="Show the jobs done">
              <span className="flex items-center gap-1.5">
                <OutcomeMark outcome="done" color={DONE} />
                <PixelText text={String(w.done)} k={4} color={DONE} />
              </span>
              <span className="block text-xs">done</span>
            </button>
            <button type="button" onClick={() => pick(stuck)} aria-pressed={same(stuck, filter)} className={btn(stuck)} title="Show the jobs that got stuck">
              <span className="flex items-center gap-1.5">
                <OutcomeMark outcome="stuck" color={STUCK} />
                <PixelText text={String(w.stuck)} k={4} color={STUCK} />
              </span>
              <span className="block text-xs">stuck · {w.stuckPct}% of {all}</span>
            </button>
            <button type="button" onClick={() => pick(any)} aria-pressed={same(any, filter)} className={btn(any)} title="Show every job in this window">
              <PixelText text={hoursWords(w.activeMin).replace(/ min$/, "M").replace(/ h /, "H ")} k={2} color={INK} />
              <span className="block text-xs">
                active, over {w.timed} of {all} jobs timed
              </span>
            </button>
          </div>
          {/* the two parts as long as the counts: 72% stuck reads as 72% stuck */}
          <div className="mt-3 flex h-3 w-full overflow-hidden border-2 border-[#1a0d00]" aria-hidden>
            <div style={{ width: `${(w.done * 100) / all}%`, background: DONE }} />
            <div style={{ width: `${(w.stuck * 100) / all}%`, background: STUCK }} />
          </div>
          {w.reasons.length ? (
            <div className="mt-3">
              <p className="mb-1 text-xs font-semibold">Why stuck, most first</p>
              <ul className="space-y-1">
                {w.reasons.map((r) => {
                  const f: PastFilter = { when, outcome: "stuck", reason: r.reason };
                  return (
                    <li key={r.reason}>
                      <button type="button" onClick={() => pick(f)} aria-pressed={same(f, filter)} className={`${btn(f)} flex w-full items-center gap-2 px-1 py-0.5 text-sm hover:bg-black/5`}>
                        <span className="w-10 shrink-0 text-right">
                          <PixelText text={String(r.n)} font="mini" k={2} color={STUCK} />
                        </span>
                        <span className="min-w-0 break-words">{r.reason}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <p className="text-sm">No job ended {when === "today" ? "today" : "in these 7 days"}.</p>
      )}
    </section>
  );
}
