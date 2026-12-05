"use client";

import { useState } from "react";
import { leadInAnyLink } from "@/lib/lead-link";
import { OpenLead } from "./_ui/lead-panel/host";

/** A to-do notice (lib/todo-notice.ts) at the top of this person's pages, with the box they tick when it is done. One
 *  about a lead carries "Open lead", which opens that lead's panel over the page they are on. */
export default function TodoNotice({ id, text, link, lead = null }: { id: string; text: string; link: string | null; lead?: string | null }) {
  const [state, setState] = useState<"open" | "busy" | "failed" | "gone">("open");
  const [done, setDone] = useState<{ by: string; at: string } | null>(null);
  if (state === "gone" && !done) return null;
  return (
    <div role="status" data-todo-notice={id} className="rounded-xl border border-accent bg-accent-tint px-4 py-3 text-[0.9375rem]">
      <p className="text-xs font-semibold text-accent-ink">To do, for you</p>
      <p className="mt-1 break-words whitespace-pre-line">{text}</p>
      {link && !(lead && leadInAnyLink(link) === lead) ? (
        <a href={link} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block font-medium break-all text-accent-ink underline">
          {link}
        </a>
      ) : null}
      {lead ? (
        <p>
          <OpenLead id={lead} className="inline-flex min-h-11 items-center font-medium text-accent-ink underline" data-todo-lead>
            Open lead
          </OpenLead>
        </p>
      ) : null}
      <label className="mt-2 flex min-h-11 w-fit cursor-pointer items-center gap-2 font-medium">
        <input
          type="checkbox"
          className="size-5"
          checked={!!done || state === "busy"}
          disabled={!!done || state === "busy"}
          data-todo-done
          onChange={async () => {
            setState("busy");
            const r = await fetch("/api/todo-notice/done", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
            const b = r?.ok ? ((await r.json().catch(() => null)) as { by: string; at: string } | null) : null;
            if (b) setDone(b);
            // 409: it is not open any more (taken off, or ticked elsewhere): nothing left to tick
            setState(b || r?.status === 409 ? "gone" : "failed");
          }}
        />
        Done
      </label>
      {done ? <p className="text-sm text-muted" data-todo-ticked>Ticked by {done.by}, {new Date(done.at).toLocaleString()}</p> : null}
      {state === "failed" ? <p className="text-sm">That did not save. Try again in a moment.</p> : null}
    </div>
  );
}
