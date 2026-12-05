"use client";

import { useState } from "react";
import { sendJson } from "@/lib/client";
import { UNUSABLE_REASONS } from "@/lib/provider-models";
import { buttonClass, Spinner, FIELD_SETTINGS as field } from "../../ui";


export default function UnusableBox({ count, body, hint, onDone, onCancel }: { count: number; body: Record<string, unknown>; hint: string; onDone: () => void; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async () => {
    setBusy(true);
    setError("");
    const sent = await sendJson<{ ok?: boolean; error?: string }>("/api/provider-finds", "POST", { ...body, reason });
    setBusy(false);
    if (sent.ok && sent.body?.ok) onDone();
    else setError(sent.body?.error ?? sent.error ?? "could not save");
  };
  return (
    <div className="mt-2 w-full space-y-2 rounded-lg bg-fill-3 p-3" data-unusable-box>
      <div className="flex flex-wrap gap-1.5">
        {UNUSABLE_REASONS.map((r: string) => (
          <button key={r} type="button" aria-pressed={reason === r} className={buttonClass(reason === r ? "prominent" : "gray", "sm")} onClick={() => setReason(reason === r ? "" : r)}>
            {r}
          </button>
        ))}
      </div>
      <label className="block text-xs font-semibold text-muted">
        Reason (optional)
        <input className={`${field} mt-1`} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Pick one above or type your own" />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={buttonClass("prominent", "sm")} disabled={busy || !count} onClick={() => void send()}>
          {busy ? <Spinner small /> : null}
          {count === 1 ? "Mark unusable" : `Mark ${count} unusable`}
        </button>
        <button type="button" className={buttonClass("gray", "sm")} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <span className="text-xs text-muted">{hint}</span>
      </div>
      {error ? <p className="text-xs text-bad">{error}</p> : null}
    </div>
  );
}
