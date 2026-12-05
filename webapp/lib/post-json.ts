
export const UNREACHABLE = "could not reach the dashboard";

export type Posted = { ok: boolean; status: number; data: Record<string, unknown> };

/** POST `body` as JSON to `url`; an answer that is not JSON reads as {}. */
export async function postJson(url: string, body: unknown): Promise<Posted> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: r.ok, status: r.status, data: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { ok: false, status: 0, data: { error: UNREACHABLE } };
  }
}

export function failText(r: Posted, verb = "save"): string {
  return (r.data.error as string | undefined) ?? `could not ${verb} (${r.status})`;
}
