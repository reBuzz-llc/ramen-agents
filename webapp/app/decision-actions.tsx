"use client";
import { useRouter } from "next/navigation";
import { createContext, useContext, useRef, useState } from "react";
import { REJECT, saidLine, type Outcome } from "@/lib/decision-outcomes";
import { sameAsBefore } from "@/lib/decision-again";
import { buttonClass, Spinner } from "./ui";

type DecisionAction = "choose" | "done" | "later" | "reject" | "note";

export function useDecisionAnswer(onSaved: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  async function answer(id: string, action: DecisionAction, note: string, choice = "", again = false) {
    setBusy(choice || action);
    setError("");
    try {
      const res = await fetch("/api/owner-decisions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, action, choice, note: note.trim().slice(0, 300), ...(again ? { again: true } : {}) }) });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        onSaved();
      }
      else setError(data.error ?? `could not save (${res.status})`);
    } catch {
      setError("could not reach the dashboard");
    } finally {
      setBusy(null);
    }
  }
  return { answer, busy, error };
}

const OPTION_FIT = "h-auto! min-h-7 max-w-full py-1 text-left whitespace-normal! pointer-coarse:min-h-9";

const SaidCtx = createContext<(line: string) => void>(() => {});
export const useDecisionSaid = () => useContext(SaidCtx);

export function DecisionSaid({ children }: { children: React.ReactNode }) {
  const [said, setSaid] = useState("");
  return (
    <SaidCtx.Provider value={setSaid}>
      {said ? (
        <p role="status" className="mb-2 rounded-md bg-fill-3 px-2 py-1.5 text-xs font-semibold text-ink" data-decision-said>
          {said}
        </p>
      ) : null}
      {children}
    </SaidCtx.Provider>
  );
}

export function AnswerColumns({ answers, busy, off, onAnswer }: { answers: Outcome[]; busy: string | null; off?: (o: Outcome) => boolean; onAnswer: (o: Outcome) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2" data-answer-columns>
      {answers.map((o, i) => (
        <div key={o.value} className="min-w-0 rounded-lg bg-fill-3 p-2">
          <button type="button" className={`${buttonClass(i === 0 ? "prominent" : "gray", "sm")} ${OPTION_FIT}`} disabled={busy !== null || !!off?.(o)} onClick={() => onAnswer(o)}>
            {busy === o.value ? <Spinner small /> : null}
            {o.label}
          </button>
          <p className="mt-1 text-xs break-words text-muted">{o.line}</p>
        </div>
      ))}
    </div>
  );
}

export function SeenButton({ id }: { id: string }) {
  const router = useRouter();
  const said = useDecisionSaid();
  const { answer, busy, error } = useDecisionAnswer(() => {
    said("Saved: Seen.");
    router.refresh();
  });
  return (
    <span className="inline-flex shrink-0 flex-col items-end">
      <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null} onClick={() => void answer(id, "done", "")}>
        {busy ? <Spinner small /> : null}
        Seen
      </button>
      {error ? <span className="max-w-[14rem] text-right text-xs text-bad">{error}</span> : null}
    </span>
  );
}

export function UndoByRule({ id, keep = false }: { id: string; keep?: boolean }) {
  const router = useRouter();
  const said = useDecisionSaid();
  const { answer, busy, error } = useDecisionAnswer(() => {
    said(keep ? "Saved: Keep it. The template stays in force." : "Saved: Undo. The Validator takes the template back at its next sweep.");
    router.refresh();
  });
  return (
    <span className="inline-flex shrink-0 flex-col items-end">
      <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null} onClick={() => void answer(id, "choose", keep ? "Kept on the Work plan page" : "Undone on the Work plan page", keep ? "Approve" : "Decline", true)}>
        {busy ? <Spinner small /> : null}
        {keep ? "Keep it" : "Undo"}
      </button>
      {error ? <span className="max-w-[14rem] text-right text-xs text-bad">{error}</span> : null}
    </span>
  );
}

export default function DecisionActions({ id, done = true, outcomes, noteOnly = false, again = false, was = "" }: { id: string; done?: boolean; outcomes?: Outcome[]; noteOnly?: boolean; again?: boolean; was?: string }) {
  const router = useRouter();
  const said = useDecisionSaid();
  const [note, setNote] = useState("");
  const picked = useRef<Outcome | null>(null);
  const { answer, busy, error } = useDecisionAnswer(() => {
    said(picked.current ? saidLine(picked.current) : "Saved.");
    router.refresh();
  });
  const noteBox = (
    <input
      className="h-7 min-w-[10rem] flex-1 rounded-md sm:max-w-xs border border-line bg-transparent px-2 text-xs text-ink"
      placeholder="Note (optional)"
      aria-label="Note"
      maxLength={300}
      value={note}
      onChange={(e) => setNote(e.target.value)}
      disabled={busy !== null}
    />
  );
  if (outcomes)
    return (
      <div className="mt-1.5 space-y-1.5">
        <AnswerColumns
          answers={outcomes}
          busy={busy}
          off={again ? sameAsBefore(was) : undefined}
          onAnswer={(o) => {
            picked.current = o;
            void (o.value === REJECT ? answer(id, "reject", note, "", again) : answer(id, "choose", note, o.value, again));
          }}
        />
        <div className="flex">{noteBox}</div>
        {error ? <p className="text-xs text-bad">{error}</p> : null}
      </div>
    );
  if (noteOnly)
    return (
      <div className="mt-1.5 space-y-1.5 rounded-lg bg-fill-3 p-2" data-note-answer>
        <label className="block text-xs font-semibold text-muted">
          Your answer
          <textarea className="mt-1 w-full rounded-md border border-line bg-panel px-2 py-1.5 text-base text-ink sm:text-sm" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy !== null} />
        </label>
        <button type="button" className={buttonClass("prominent", "sm")} disabled={busy !== null || !note.trim()} onClick={() => { picked.current = { value: "note", label: "Your answer", line: "It goes to whoever asked." }; void answer(id, "note", note, "", again); }}>
          {busy === "note" ? <Spinner small /> : null}
          Answer with a note
        </button>
        {error ? <p className="text-xs text-bad">{error}</p> : null}
      </div>
    );
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      {done ? (
        <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null} onClick={() => { picked.current = null; void answer(id, "done", note); }}>
          {busy === "done" ? <Spinner small /> : null}
          Done
        </button>
      ) : null}
      {noteBox}
      {error ? <p className="w-full text-xs text-bad">{error}</p> : null}
    </div>
  );
}

export function TemplatePairs({ id, outcomes, channel, beforeLabel, before, afterLabel, after, again = false, was = "" }: {
  id: string; outcomes: Outcome[]; channel: string; beforeLabel: string; before: string; afterLabel: React.ReactNode; after: string; again?: boolean; was?: string;
}) {
  const router = useRouter();
  const said = useDecisionSaid();
  const [note, setNote] = useState("");
  const [shown, setShown] = useState(true);
  const picked = useRef<Outcome | null>(null);
  const { answer, busy, error } = useDecisionAnswer(() => {
    said(picked.current ? saidLine(picked.current) : "Saved.");
    router.refresh();
  });
  const off = again ? sameAsBefore(was) : () => false;
  const button = (o: Outcome | undefined, prominent: boolean, order: string) =>
    o ? (
      <div className={`min-w-0 rounded-lg bg-fill-3 p-2 ${order}`} data-template-answer={o.value}>
        <button type="button" className={`${buttonClass(prominent ? "prominent" : "gray", "sm")} ${OPTION_FIT}`} disabled={busy !== null || off(o)}
          onClick={() => { picked.current = o; void answer(id, "choose", note, o.value, again); }}>
          {busy === o.value ? <Spinner small /> : null}
          {o.label}
        </button>
        <p className="mt-1 text-xs break-words text-muted">{o.line}</p>
      </div>
    ) : null;
  const text = (label: React.ReactNode, body: string, order: string, side: string) =>
    shown ? (
      <div className={`min-w-0 ${order}`} data-template-side={side}>
        <p className="text-muted">{label}</p>
        <p className="mt-0.5 max-h-80 overflow-y-auto rounded-md bg-fill-3 px-2 py-1.5 whitespace-pre-wrap break-words text-ink">{body || "(none on file)"}</p>
      </div>
    ) : null;
  return (
    <div className="mt-1 space-y-1.5" data-template-pairs>
      <button type="button" aria-expanded={shown} onClick={() => setShown(!shown)}
        className="inline-flex min-h-7 cursor-pointer items-center font-semibold text-accent pointer-coarse:min-h-9">
        {shown ? `Hide the ${channel} text` : `Read the ${channel} text`}
      </button>
      {/* phone: before, Don't use it, after, Use this template; from 640 px: the texts side by side, the answers under them */}
      <div className="grid gap-2 sm:grid-cols-2">
        {text(beforeLabel, before, "order-1 sm:order-1", "before")}
        {button(outcomes.find((o) => o.value === "Decline"), false, "order-2 sm:order-3")}
        {text(afterLabel, after, "order-3 sm:order-2", "after")}
        {button(outcomes.find((o) => o.value === "Approve"), true, "order-4 sm:order-4")}
      </div>
      <div className="flex">
        <input className="h-7 min-w-[10rem] flex-1 rounded-md border border-line bg-transparent px-2 text-xs text-ink sm:max-w-xs" placeholder="Note (optional)" aria-label="Note"
          maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} disabled={busy !== null} />
      </div>
      {error ? <p className="text-xs text-bad">{error}</p> : null}
    </div>
  );
}
