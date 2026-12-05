"use client";
import { useSaveAction } from "./save-action";

export default function SeenButton({ id, text }: { id: string; text: string }) {
  const { save, busy, error } = useSaveAction();
  const seen = () => save("seen", "/api/health-seen", { id, text });
  return (
    <span className="shrink-0">
      <button type="button" onClick={() => void seen()} disabled={busy !== null} className="min-h-8 min-w-12 rounded-md border border-bad/40 bg-white/60 px-2 text-xs font-semibold text-bad disabled:opacity-50 lg:min-h-0 lg:py-0.5" title="Hide this until it changes">
        {busy !== null ? "…" : "Seen"}
      </button>
      {error ? <span className="ml-1 text-xs">{error}</span> : null}
    </span>
  );
}
