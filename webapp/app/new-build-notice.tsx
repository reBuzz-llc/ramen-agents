"use client";

import { useCallback, useEffect, useState } from "react";
import { useVisibleInterval } from "./hooks";

export default function NewBuildNotice({ build }: { build: string }) {
  const [newer, setNewer] = useState(false);
  const check = useCallback(async () => {
    if (!build) return;
    try {
      const r = await fetch("/api/build", { cache: "no-store" });
      const b = ((await r.json()) as { build?: string }).build ?? "";
      if (b && b !== build) setNewer(true);
    } catch {
      /* offline or restarting: ask again later */
    }
  }, [build]);
  useVisibleInterval(() => void check(), 60_000);
  useEffect(() => {
    const again = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [check]);
  if (!newer) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-3 bg-ink px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-sm text-bg" data-new-build>
      A newer version of the dashboard is live.
      <button type="button" onClick={() => window.location.reload()} className="pressable rounded-full bg-bg px-3 py-1 text-xs font-semibold text-ink">
        Reload
      </button>
    </div>
  );
}
