"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FORGE_OUTCOMES, saidLine } from "@/lib/decision-outcomes";
import { AnswerColumns, useDecisionSaid } from "./decision-actions";

export default function ForgeActions({ id }: { id: string }) {
  const router = useRouter();
  const said = useDecisionSaid();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  async function send(status: string) {
    setBusy(status);
    setError("");
    try {
      const res = await fetch("/api/forge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, status, note }) });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setError(data.error ?? `could not save (${res.status})`);
      else {
        const o = FORGE_OUTCOMES.find((x) => x.value === status);
        if (o) said(saidLine(o));
        router.refresh();
      }
    } catch {
      setError("could not reach the dashboard");
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="mt-1.5 space-y-1.5">
      <AnswerColumns answers={FORGE_OUTCOMES} busy={busy} off={(o) => o.value === "no" && !note.trim()} onAnswer={(o) => void send(o.value)} />
      <input
        className="h-7 w-full min-w-0 rounded-md border border-line bg-transparent px-2 text-xs text-ink sm:max-w-xs"
        placeholder="Note for the member (needed for No)"
        aria-label="Note for the member"
        maxLength={300}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        disabled={busy !== null}
      />
      {error ? <p className="text-xs text-bad">{error}</p> : null}
    </div>
  );
}
