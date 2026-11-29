"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PERSONA_OUTCOMES, saidLine } from "@/lib/decision-outcomes";
import { AnswerColumns, useDecisionSaid } from "./decision-actions";
import { buttonClass, Spinner } from "./ui";

export default function OwnerItemDone({ id, revert = false }: { id: string; revert?: boolean }) {
  const router = useRouter();
  const said = useDecisionSaid();
  const [busy, setBusy] = useState<"done" | "revert" | null>(null);
  const [error, setError] = useState("");
  async function send(kind: "done" | "revert") {
    setBusy(kind);
    setError("");
    try {
      const res = await fetch("/api/owner-items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(kind === "revert" ? { id, revert: true } : { id }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        said(revert ? saidLine(kind === "revert" ? PERSONA_OUTCOMES.revert : PERSONA_OUTCOMES.keep) : "Saved: Done.");
        router.refresh();
      } else setError(data.error ?? `could not save (${res.status})`);
    } catch {
      setError("could not reach the dashboard");
    } finally {
      setBusy(null);
    }
  }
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
