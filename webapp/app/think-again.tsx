"use client";
import { useState } from "react";
import { buttonClass } from "./ui";

export default function ThinkAgain({ off = "", chose = "", line = "", note = "", children }: { off?: string; chose?: string; line?: string; note?: string; children?: React.ReactNode }) {
  // open for the answer it was opened on: once the new answer is saved and the page refreshes, `chose` changes and it closes
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = openFor !== null && openFor === chose;
  const setOpen = (v: boolean) => setOpenFor(v ? chose : null);
  if (off)
    return (
      <span className="mt-0.5 flex flex-wrap items-center gap-x-2" data-think-again-off>
        <button type="button" className={buttonClass("gray", "sm")} disabled>
          Think again
        </button>
        <span>{off}</span>
      </span>
    );
  if (!open)
    return (
      <span className="mt-0.5 flex flex-wrap items-center gap-x-2">
        <button type="button" className={buttonClass("gray", "sm")} onClick={() => setOpen(true)} data-think-again>
          Think again
        </button>
        {note ? <span data-think-again-note>{note}</span> : null}
      </span>
    );
  return (
    <div className="mt-1 rounded-lg border border-line p-2 text-sm text-ink" data-think-again-card>
      <p className="text-xs font-semibold text-ink">{chose}</p>
      {line ? <p className="text-xs break-words text-muted">{line}</p> : null}
      {children}
      <button type="button" className={`${buttonClass("gray", "sm")} mt-1.5`} onClick={() => setOpen(false)}>
        Keep my answer
      </button>
    </div>
  );
}
