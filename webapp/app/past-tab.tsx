"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { PastBoard, PastFilter } from "@/lib/past-board";
import { NO_QUERY, queryOf, searchOf, type PastQuery } from "@/lib/past-page";
import { usePoll } from "./hooks";
import { setFamily } from "@/lib/world-looks";
import { PastBoardView } from "./past-board-view";
import { PastRows } from "./past-rows-view";
import { PastDayView } from "./past-day-view";
import { PlaceholderRows } from "./placeholder-rows";

type Board = PastBoard & { members: { slug: string; name: string }[]; reasons: { reason: string; n: number }[]; family: string[] };

const PICK = "h-9 min-w-0 rounded-lg border border-line bg-panel px-2 text-sm text-ink";

export function PastTab() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname() ?? "/work-plan/past";
  const query = queryOf(new URLSearchParams(params?.toString() ?? ""));
  const board = usePoll<Board>("work-plan?part=past-board", 60000);
  // a pick or a tap is a step Back can undo; the search box replaces as it is typed, so Back skips the keystrokes
  const set = (q: PastQuery, how: "push" | "replace" = "push") => router[how](`${path}${searchOf(q)}`, { scroll: false });
  // the search box answers after a pause in the typing, not on each key
  const [typed, setTyped] = useState(query.q);
  useEffect(() => {
    if (typed.trim() === query.q.trim()) return;
    const t = window.setTimeout(() => set({ ...query, q: typed.trim() }, "replace"), 350);
    return () => window.clearTimeout(t);
  });
  const onBoard = (f: PastFilter) => set({ ...query, ...f });
  // the home page's order, so each portrait has its colours there; set during render, before the portraits below draw
  // (their effects run before this component's), as the Family board does
  if (board.data?.family?.length) setFamily(board.data.family);
  const members = board.data?.members ?? [];
  const reasons = board.data?.reasons ?? [];
  return (
    <>
      <PastBoardView board={board.data} filter={query} onFilter={onBoard} />
      {board.data ? <PastDayView /> : null}
      <div data-past-filters role="search" className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <select aria-label="Member" value={query.member} onChange={(e) => set({ ...query, member: e.target.value })} className={PICK}>
          <option value="">Every member</option>
          {members.map((m) => (
            <option key={m.slug} value={m.slug}>
              {m.name}
            </option>
          ))}
        </select>
        <select aria-label="Outcome" value={query.outcome} onChange={(e) => set({ ...query, outcome: e.target.value as PastQuery["outcome"], reason: e.target.value === "done" ? "" : query.reason })} className={PICK}>
          <option value="">Done or stuck</option>
          <option value="done">Done</option>
          <option value="stuck">Stuck</option>
        </select>
        <select aria-label="Why stuck" value={query.reason} onChange={(e) => set({ ...query, reason: e.target.value, outcome: e.target.value ? "stuck" : query.outcome })} className={`${PICK} col-span-2 sm:max-w-[18rem]`}>
          <option value="">Any reason</option>
          {reasons.map((r) => (
            <option key={r.reason} value={r.reason}>
              {r.reason} ({r.n})
            </option>
          ))}
          {query.reason && !reasons.some((r) => r.reason === query.reason) ? <option value={query.reason}>{query.reason}</option> : null}
        </select>
        <select aria-label="When" value={query.when} onChange={(e) => set({ ...query, when: e.target.value as PastQuery["when"] })} className={PICK}>
          <option value="">Any day</option>
          <option value="today">Today</option>
          <option value="week">Last 7 days</option>
        </select>
        <input type="search" aria-label="Search tasks and notes" placeholder="Search tasks and notes" value={typed} onChange={(e) => setTyped(e.target.value)} className={`${PICK} sm:w-60`} />
      </div>
      {/* a new query is a new list: read at once, never the last query's rows under the new words */}
      {board.data ? <PastRows key={searchOf(query)} query={query} onClear={() => { setTyped(""); set(NO_QUERY); }} /> : <PlaceholderRows rows={5} />}
    </>
  );
}
