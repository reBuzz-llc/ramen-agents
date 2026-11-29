"use client";
import { useState } from "react";
import { filterGlossary, type GlossaryItem, type GlossarySection } from "@/lib/glossary";
import { Panel } from "../../ui";

const OPEN_TITLE = "Open questions: names not settled yet";

export default function GlossaryView({ sections, open = [] }: { sections: GlossarySection[]; open?: GlossaryItem[] }) {
  const [q, setQ] = useState("");
  const shown = filterGlossary(sections, q);
  const openShown = open.length ? filterGlossary([{ title: OPEN_TITLE, items: open }], q)[0]?.items ?? [] : [];
  const count = shown.reduce((n, s) => n + s.items.length, 0) + openShown.length;
  return (
    <div className="space-y-4">
      {/* the fixed toolbar is the safe area plus 3.75rem tall: the box sticks just under it, on the page's own background */}
      <div className="sticky top-[calc(env(safe-area-inset-top)+3.875rem)] z-20 -mx-1 bg-bg px-1 pt-1 pb-2">
        <label className="sr-only" htmlFor="glossary-search">
          Search the glossary
        </label>
        <input
          id="glossary-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search names and meanings, e.g. tick, Peek, LD21"
          autoComplete="off"
          className="w-full rounded-xl bg-fill-3 px-4 py-2.5 text-base text-ink shadow-sm placeholder:text-muted focus:ring-2 focus:ring-sys-blue/40 focus:outline-none"
        />
        {q.trim() ? (
          <p role="status" className="mt-1 px-1 text-xs text-muted">
            {count ? `${count} match${count === 1 ? "" : "es"}` : "Nothing matches. Try one word."}
          </p>
        ) : null}
      </div>
      {shown.map((s) => (
        <Panel key={s.title} title={s.title}>
          <Items items={s.items} />
        </Panel>
      ))}
      {openShown.length ? (
        <Panel title={OPEN_TITLE} hint="Not entries yet: places where the Team uses more than one word for the same thing.">
          <Items items={openShown} />
        </Panel>
      ) : null}
    </div>
  );
}

function Items({ items }: { items: GlossaryItem[] }) {
  return (
    <dl className="divide-y divide-line">
      {items.map((i) => (
        <div key={i.term} className="py-2.5">
          <dt className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <span className="font-semibold break-words text-ink">{i.term}</span>
            {i.since ? <span className="text-xs text-muted tabular-nums">since {i.since}</span> : null}
          </dt>
          <dd className="mt-0.5 text-sm break-words whitespace-pre-line text-ink/80">{i.what}</dd>
        </div>
      ))}
    </dl>
  );
}
