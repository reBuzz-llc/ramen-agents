import type { TestResult } from "./keys";

export const CANT_TEST = "A free test cannot prove this key";
const NOTHING_USED = "Nothing was used or charged.";
export const REAL_TEST = "Real test (one tiny call)";
const TINY_CALL_HERE = `A real test makes one tiny model call, using a few tokens of its free allowance: press ${REAL_TEST} to run it.`;
const TINY_CALL_OFF = "A real test would make one tiny model call; it is not offered here because the bots do not use this provider yet.";
const NO_ALLOWANCE_ON_FILE = "A real test would call a model, so it stays off: our notes do not show a free allowance on this provider.";
const NOT_A_KEY = "ramen-no-bill-check-not-a-real-key";
const PAID = /\bpaid\b|pay[- ]?as[- ]?you[- ]?go|\bpaygo\b|(?:credit )?card required|card on file|pay[- ]per[- ]call|micro-?payments?|one[- ]time credit|\btrial|per (second|call|token|request)|\bbill/i;
const FREE = /\bfree\b|\bno card\b/i;
const NO_CARD = /\b(?:no|without(?: a| any)?|doesn'?t (?:need|require)(?: a)?|not requiring(?: a)?)\s+(?:[\w-]+(?:,\s*(?:or\s+)?|\s+or\s+))*(?:credit\s+)?card(?:\s+(?:required|needed))?\b|\b(?:credit\s+)?card\s+(?:is\s+)?not\s+(?:required|needed)\b|\b(?:credit\s+)?card\s+required\s*:\s*no\b/gi;
const NO_PAID = /\bno\s+(?:paid\s+(?:plans?|tiers?)|billing)(?:\s+required)?\b/gi;
const RATE = /\b\d[\d,.]*\s*[km]?\s*(?:requests?|calls?|tokens?|req)\s+per\s+(?:second|minute|hour|day|month)\b/gi;

/** Whether the catalogue's note says the provider costs nothing. An empty or unclear note is not free. */
export const noteIsFree = (note: string) => !PAID.test(note.replace(NO_CARD, " ").replace(NO_PAID, " ").replace(RATE, " ")) && FREE.test(note);

/** Whether Test may send a chat call. A note that promises only ":free" models holds only for a model with that ending. */
export function mayChat(p: { note: string; model: string }, inChain: boolean): boolean {
  if (!inChain || !noteIsFree(p.note)) return false;
  return !/:free\b/i.test(p.note) || /:free$/i.test(p.model);
}

export const cantTest = (because: string, note: string | null = "", realTest = false): TestResult => ({
  ok: false, level: "untested",
  message: `${CANT_TEST}: ${because}. ${NOTHING_USED}${note === null ? "" : ` ${noteIsFree(note) ? (realTest ? TINY_CALL_HERE : TINY_CALL_OFF) : NO_ALLOWANCE_ON_FILE}`}`,
});

export type Answer = { status: number; text: string; web?: "" | "html" | "botcheck" | null };
export type NoBillTools = {
  call: (url: string, init: RequestInit) => Promise<Answer>;
  why: (text: string, key: string) => string;
  web?: (w: "html" | "botcheck") => TestResult;
};

/** The key against the provider's model list only: GET requests, never a chat or generate call. */
export async function noBillTest(p: { name: string; baseUrl: string; kind: string; note?: string; realTest?: boolean }, key: string, t: NoBillTools): Promise<TestResult> {
  const base = p.baseUrl.replace(/\/$/, "");
  if (!base) return cantTest(`${p.name} has no address for a free check`, p.note, p.realTest);
  const gemini = p.kind === "gemini";
  const url = gemini ? `${base}/models?pageSize=1` : `${base}/models`;
  const headers = (k: string): Record<string, string> => (gemini ? { "x-goog-api-key": k } : { authorization: `Bearer ${k}` });
  const refused = (status: number) => status === 401 || status === 403 || (gemini && status === 400);

  const list = await t.call(url, { headers: headers(key) });
  if (list.web) return t.web?.(list.web) ?? { ok: false, level: "error", message: `${p.name} answered with a web page, not its API.` };
  if (refused(list.status)) return { ok: false, level: "rejected", message: `Key rejected (${list.status}): ${t.why(list.text, key)}` };
  if (list.status === 404 || list.status === 405) return cantTest(`${p.name} has no model list`, p.note, p.realTest);
  if (list.status >= 300) return { ok: false, level: "error", message: `${p.name}'s model list answered ${list.status}: ${t.why(list.text, key)}` };
  const other = await t.call(url, { headers: headers(NOT_A_KEY) });
  if (!refused(other.status)) return cantTest(`${p.name}'s model list answers any key`, p.note, p.realTest);
  return { ok: true, level: "valid", message: "Key is valid (its model list answered). No chat call was made, so credit and quota were not checked." };
}

export async function listOnlyStatus(name: string, baseUrl: string, key: string, get: (url: string, init: RequestInit) => Promise<{ status: number; body: unknown }>): Promise<{ ok: boolean; detail: string; verified?: boolean }> {
  const r = await noBillTest({ name, baseUrl, kind: "openai" }, key, {
    call: async (url, init) => {
      const a = await get(url, init);
      return { status: a.status, text: JSON.stringify(a.body ?? "") };
    },
    why: (text, k) => (text.match(/"message":"([^"]{0,140})/)?.[1] ?? "no reason given").split(k).join("…"),
  });
  if (r.level === "valid") return { ok: true, verified: false, detail: "Key accepted by the model list; no model was called" };
  if (r.level === "untested") return { ok: true, verified: false, detail: r.message };
  return { ok: false, detail: r.message };
}
