"use client";

import { useState } from "react";
import { hhmmOf } from "@/lib/local-time";
import { dayOf, stepDay, type DayBar, type DayLanes } from "@/lib/past-day";
import { outcomeWord, tookWords } from "@/lib/past-page";
import { usePoll, useNow } from "./hooks";
import { PixelText } from "./pixel-text";
import Portrait from "./portrait";

const DONE = "#2f7d32";
const STUCK = "#b42318";
const OTHER = "#6b5a4a";
const PANEL = "rounded-lg border-4 border-[#1a0d00] bg-[#fffaf0] p-3 text-[#1a0d00] shadow-[0_3px_0_#1a0d00]";
const DAY_MIN = 24 * 60;
const pct = (m: number) => `${(m / DAY_MIN) * 100}%`;
const colorOf = (s: string) => (s === "done" ? DONE : s === "stuck" ? STUCK : OTHER);
const hhmm = (iso: string | null) => (iso ? hhmmOf(iso) : "—");

export function PastDayView() {
  const now = useNow(60_000);
  const [picked, setPicked] = useState<string>("");
  const today = now ? dayOf(null, now) : "";
  const day = picked || today;
  const feed = usePoll<DayLanes>(day ? `work-plan?part=past-day&day=${day}` : "work-plan?part=past-day", 60000);
  const [bar, setBar] = useState<DayBar & { name: string } | null>(null);
  const data = feed.data && feed.data.day === day ? feed.data : null;
  const go = (d: string) => {
    setPicked(d);
    setBar(null);
  };
  return (
    <section data-past-day className={`${PANEL} mb-5`} aria-label="Day timeline">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto">
          <PixelText text={day === today ? "The day: today" : `The day: ${day.slice(5)}`} k={2} color="#1a0d00" />
        </h2>
        <button type="button" onClick={() => go(stepDay(day, -1))} className="pressable rounded-md border-2 border-[#1a0d00] px-2 py-0.5 text-xs font-bold" aria-label="The day before">
          ‹ Before
        </button>
        <button type="button" onClick={() => go(stepDay(day, 1))} disabled={!day || day >= today} className="pressable rounded-md border-2 border-[#1a0d00] px-2 py-0.5 text-xs font-bold disabled:opacity-40" aria-label="The day after">
          After ›
        </button>
      </div>
      {!data ? (
        <div className="h-24" aria-hidden />
      ) : !data.lanes.length ? (
        <p className="text-sm">No job ran on this day.</p>
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[46rem]">
            {/* the hours, every three */}
            <div className="relative ml-[9.5rem] h-4 text-[10px] tabular-nums" aria-hidden>
              {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => (
                <span key={h} className="absolute -translate-x-1/2" style={{ left: pct(h * 60) }}>
                  {String(h).padStart(2, "0")}
                </span>
              ))}
            </div>
            <ol className="space-y-1">
              {data.lanes.map((l) => (
                <li key={l.slug} className="flex items-center gap-2">
                  <span className="sticky left-0 z-10 flex w-36 shrink-0 items-center gap-1 bg-[#fffaf0] text-xs font-semibold">
                    <span className="shrink-0 overflow-hidden" style={{ height: 22 }} aria-hidden>
                      <Portrait slug={l.slug} size={36} />
                    </span>
                    <span className="truncate">{l.name}</span>
                  </span>
                  <span className="relative h-5 flex-1 border-y border-[#1a0d00]/15" style={{ backgroundImage: "repeating-linear-gradient(90deg, rgb(26 13 0 / 0.08) 0 1px, transparent 1px 12.5%)" }}>
                    {l.bars.map((b) => (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => setBar(bar?.key === b.key ? null : { ...b, name: l.name })}
                        aria-pressed={bar?.key === b.key}
                        aria-label={`${l.name}: ${b.task}, ${outcomeWord(b.status)}, ${hhmm(b.started)} to ${hhmm(b.ended)}`}
                        title={`${b.task} · ${outcomeWord(b.status)}`}
                        className={`absolute top-0.5 bottom-0.5 rounded-[2px] ${bar?.key === b.key ? "outline outline-2 outline-offset-1 outline-[#ff6600]" : ""}`}
                        style={{ left: pct(b.at), width: `max(3px, ${pct(b.len)})`, background: colorOf(b.status), opacity: b.wall ? 0.55 : 1 }}
                      />
                    ))}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
      {bar ? (
        <p role="status" className="mt-2 text-sm break-words">
          <span className="font-semibold">{bar.name}</span> · {bar.task} · <span style={{ color: colorOf(bar.status) }} className="font-semibold">{outcomeWord(bar.status)}</span> · {hhmm(bar.started)} to {hhmm(bar.ended)} · {tookWords(bar.activeMin)} active
          {bar.reason ? ` · ${bar.reason}` : ""}
        </p>
      ) : data?.lanes.length ? (
        <p className="mt-2 text-xs">
          {data.jobs} {data.jobs === 1 ? "job" : "jobs"} · each bar as long as the job was active · paler: no active time kept, the clock time instead · tap a bar for what it was
        </p>
      ) : null}
    </section>
  );
}
