"use client";

import { useState } from "react";
import { btnPrimary } from "@/lib/ui-classes";

/** The team notice (lib/team-notice.ts) at the top of every page, until this person presses Seen. Plain text: React
 *  escapes it, and the one link arrives already checked as an https address. */
export default function TeamNoticeBanner({ id, text, link }: { id: string; text: string; link: string | null }) {
  const [state, setState] = useState<"shown" | "busy" | "gone" | "failed">("shown");
  if (state === "gone") return null;
  return (
    <div role="status" data-team-notice={id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-accent bg-accent-tint px-4 py-3 text-[0.9375rem]">
      <div className="min-w-0 flex-1">
        <p className="break-words whitespace-pre-line">{text}</p>
        {link ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block font-medium break-all text-accent-ink underline" data-team-notice-link>
            {link}
          </a>
        ) : null}
        {state === "failed" ? <p className="mt-1 text-sm">That did not save. Try again in a moment.</p> : null}
      </div>
      <button
        type="button"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          const r = await fetch("/api/team-notice/seen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
          // 409: that notice is no longer up (taken down or replaced): nothing left to mark
          setState(r?.ok || r?.status === 409 ? "gone" : "failed");
        }}
        className={`${btnPrimary} shrink-0`}
        data-team-notice-seen
      >
        Seen
      </button>
    </div>
  );
}
