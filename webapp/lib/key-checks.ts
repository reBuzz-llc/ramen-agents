// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers accept it
import { cantTest, noBillTest } from "./key-no-bill.ts";
import type { TestResult } from "./keys";

type Check = (key: string) => Promise<TestResult>;

async function call(url: string, init: RequestInit): Promise<{ status: number; text: string }> {
  const res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(20000) });
  return { status: res.status, text: (await res.text()).slice(0, 600) };
}
const why = (text: string, key: string) => {
  let m = text;
  try {
    const j = JSON.parse(text) as { error?: { message?: string } | string; message?: string; detail?: string; msg?: string };
    m = (typeof j.error === "string" ? j.error : j.error?.message) ?? j.message ?? j.detail ?? j.msg ?? text;
  } catch {
    /* plain text */
  }
  if (/<\/?(html|body|pre|title|head)\b/i.test(m)) m = (m.match(/<pre>([\s\S]*?)<\/pre>/i)?.[1] ?? m.replace(/<head>[\s\S]*?<\/head>/i, "")).replace(/<[^>]+>/g, " ");
  return m.split(key).join("…").replace(/[A-Za-z0-9_-]{24,}/g, "…").replace(/\s+/g, " ").trim().slice(0, 160);
};
const verdict = (name: string, r: { status: number; text: string }, key: string, works: string): TestResult =>
  r.status < 300 ? { ok: true, level: "works", message: works }
    : r.status === 401 || r.status === 403 ? { ok: false, level: "rejected", message: `Key rejected (${r.status}): ${why(r.text, key)}` }
      : r.status === 402 || r.status === 429 ? { ok: false, level: "no-quota", message: `Key is valid, but no quota or credit (${r.status}): ${why(r.text, key)}` }
        : { ok: false, level: "error", message: `${name} answered ${r.status}: ${why(r.text, key)}` };

const listOnly = (name: string, base: string): Check => (key) => noBillTest({ name, baseUrl: base, kind: "openai" }, key, { call, why });

export const KEY_CHECKS: Record<string, Check> = {
  dahl: listOnly("Dahl", "https://inference.dahl.global/v1"),
  freetheai: listOnly("FreeTheAI", "https://api.freetheai.org/v1"),
  langsearch: async () => cantTest("LangSearch's only check is a real search", null),
  microlink: async () => cantTest("Microlink's only check is a real preview", null),
  apify: async (key) => verdict("Apify", await call("https://api.apify.com/v2/users/me", { headers: { authorization: `Bearer ${key}` } }), key, "Key works: the account answered."),
};
