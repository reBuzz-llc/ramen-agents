// The shared ledger's health line for a provider (model_calls.json "health"), for Key providers -> All keys. Pure.
export type Health = { last_ok?: string; last_fail?: string; first_fail?: string; last_reason?: string; spent?: string };
export type KeyTest = { at: string; ok: boolean; level: string; message: string };
export function healthLine(h: Health | undefined, day: string, test?: KeyTest | null): { state: "limited" | "not working" | "ready"; note: string } | null {
  if (!h) return null;
  if (h.spent && (h.spent === day || h.spent === day.slice(0, 7))) return { state: "limited", note: `Allowance spent ${h.spent === day ? "today: back at midnight" : "this month: back on the 1st"}` };
  if (h.last_fail && (!h.last_ok || h.last_fail > h.last_ok)) {
    const since = (h.first_fail ?? h.last_fail).replace("T", " ").slice(11, 16);
    const why = h.last_reason ? ` (${h.last_reason})` : "";
    if (test && test.at > h.last_fail) {
      const t = test.at.replace("T", " ").slice(11, 16);
      if (test.ok) return { state: "ready", note: `Test passed at ${t}; the bots' last call failed at ${h.last_fail.slice(11, 16)}${why} and clears on their next good one` };
      return { state: "not working", note: `Not answering since ${since}${why}; test at ${t}: ${test.message}` };
    }
    return { state: "not working", note: `Not answering since ${since}${why}` };
  }
  return null;
}

export type DahlKey = { key_saved?: string; last_request?: string; last_ok?: string; last_result?: string; burns_at?: string; checked?: string };
const md = (iso?: string) => (iso ? iso.replace("T", " ").slice(5, 16) : "");
export function dahlLine(d: DahlKey | null | undefined): { note: string; broken: boolean } | null {
  if (!d || (!d.last_request && !d.last_result)) return null;
  if (/refused|\b40[13]\b/i.test(d.last_result ?? "")) return { note: "Not working: paste a new key (Dahl gives one key and does not renew it)", broken: true };
  const parts = [d.last_request ? `Last request ${md(d.last_request)}` : "", d.burns_at ? `tokens burn ${md(d.burns_at)}` : "", "kept alive automatically after 5 idle days"];
  return { note: parts.filter(Boolean).join(" · "), broken: false };
}
