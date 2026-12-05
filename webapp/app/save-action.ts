"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { failText, postJson, UNREACHABLE } from "@/lib/post-json";

type SaveOptions = {
  verb?: string;
  /** router.refresh() after a saved answer; true by default */
  refresh?: boolean;
  /** run after a saved answer, before the refresh */
  onOk?: (data: Record<string, unknown>) => void | Promise<void>;
};

/** `save(key, url, body)`: `busy` is that key while the POST runs (which button shows the spinner), `error` the words when it
 *  failed; resolves true when saved. */
export function useSaveAction<K extends string = string>() {
  const router = useRouter();
  const [busy, setBusy] = useState<K | null>(null);
  const [error, setError] = useState("");
  async function save(key: K, url: string, body: unknown, o: SaveOptions = {}): Promise<boolean> {
    setBusy(key);
    setError("");
    try {
      const r = await postJson(url, body);
      if (!r.ok) {
        setError(failText(r, o.verb));
        return false;
      }
      try {
        await o.onOk?.(r.data);
        if (o.refresh !== false) router.refresh();
      } catch {
        // the old copies said this for any throw after the answer too, so a failing onOk is never silent
        setError(UNREACHABLE);
        return false;
      }
      return true;
    } finally {
      setBusy(null);
    }
  }
  return { save, busy, error, setError };
}
