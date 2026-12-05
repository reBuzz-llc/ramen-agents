"use client";
import { useSaveAction } from "./save-action";
import { buttonClass, Spinner } from "./ui";

export default function CeoChangeUndo({ id }: { id: string }) {
  const { save, busy, error } = useSaveAction();
  const undo = () => save("undo", "/api/ceo-changes", { id }, { verb: "undo" });
  return (
    <span className="inline-flex shrink-0 flex-col items-end">
      <button type="button" className={buttonClass("gray", "sm")} disabled={busy !== null} onClick={() => void undo()} title="Put the value from before this change back">
        {busy !== null ? <Spinner small /> : null}
        Undo
      </button>
      {error ? <span className="max-w-[14rem] text-right text-xs text-bad">{error}</span> : null}
    </span>
  );
}
