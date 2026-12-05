"use client";
import { PERSONA_OUTCOMES, saidLine } from "@/lib/decision-outcomes";
import { AnswerColumns, useDecisionSaid } from "./decision-actions";
import { useSaveAction } from "./save-action";
import { buttonClass, Spinner } from "./ui";

export default function OwnerItemDone({ id, revert = false }: { id: string; revert?: boolean }) {
  const said = useDecisionSaid();
  const { save, busy, error } = useSaveAction<"done" | "revert">();
  const send = (kind: "done" | "revert") =>
    save(kind, "/api/owner-items", kind === "revert" ? { id, revert: true } : { id }, {
      onOk: () => said(revert ? saidLine(kind === "revert" ? PERSONA_OUTCOMES.revert : PERSONA_OUTCOMES.keep) : "Saved: Done."),
    });
  if (revert)
    return (
      <div className="mt-1.5 w-full">
        <AnswerColumns answers={[PERSONA_OUTCOMES.keep, PERSONA_OUTCOMES.revert]} busy={busy} onAnswer={(o) => void send(o.value === "revert" ? "revert" : "done")} />
        {error ? <p className="mt-1 text-xs text-bad">{error}</p> : null}
      </div>
    );
  return (
    <span className="inline-flex shrink-0 flex-col items-end">
      <span className="inline-flex gap-1.5">
        <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null} onClick={() => void send("done")}>
          {busy === "done" ? <Spinner small /> : null}
          Done
        </button>
      </span>
      {error ? <span className="max-w-[14rem] text-right text-xs text-bad">{error}</span> : null}
    </span>
  );
}
