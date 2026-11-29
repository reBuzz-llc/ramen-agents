// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { FREE_ONLY, OWN_KEYS } from "./ext-keys.ts";

const PAGES: Record<string, string> = {
  // AI models
  gemini: "https://aistudio.google.com/apikey",
  groq: "https://console.groq.com/keys",
  mistral: "https://console.mistral.ai/api-keys",
  openrouter: "https://openrouter.ai/settings/keys",
  "ollama-cloud": "https://ollama.com/settings/keys",
  zai: "https://z.ai/manage-apikey/apikey-list",
  openai: "https://platform.openai.com/api-keys",
  deepseek: "https://platform.deepseek.com/api_keys",
  together: "https://api.together.ai/settings/api-keys",
  replicate: "https://replicate.com/account/api-tokens",
  moonshot: "https://platform.moonshot.ai/console/api-keys",
  sambanova: "https://cloud.sambanova.ai/apis",
  cerebras: "https://cloud.cerebras.ai/",
  orcarouter: "https://www.orcarouter.ai/",
  freeai: "https://free.ai/api/",
  freetheai: "https://github.com/Free-The-Ai/free-ai",
  speka: "https://speka.me/",
  "gonka-broker": "https://gonkabroker.com/",
  "dahl-inference": "https://inference.dahl.global/",
  dahl: "https://inference.dahl.global/",
  // search, checks, storage, tools
  tavily: "https://app.tavily.com/home",
  langsearch: "https://langsearch.com/",
  apify: "https://console.apify.com/settings/integrations",
  "cloudflare-pages": "https://dash.cloudflare.com/profile/api-tokens",
  "cloudflare-r2": "https://dash.cloudflare.com/?to=/:account/r2/api-tokens",
  quickemailverification: "https://quickemailverification.com/",
  sniffmail: "https://sniffmail.io/",
  microlink: "https://microlink.io/",
  ezverify: "https://ezverify.app/",
  textperfector: "https://textperfector.com/",
};

/** Keys that are this install's own (lib/ext-keys.ts), not a provider's: no provider page to send them to. */
const OWN = OWN_KEYS;

export type KeyFix = { url: string; host: string } | null;

/** Pay-as-you-go from the first call: kept only as a last resort, and with no key page where the install runs on free
 *  tiers only (lib/ext-keys.ts FREE_ONLY). */
export const PAID_ONLY = new Set(["deepseek", "openai", "moonshot", "replicate", "together", "cerebras"]);

/** The page to make a new key for this provider, or null. */
export function keyPage(name: string): KeyFix {
  if (OWN.test(name) || (FREE_ONLY && PAID_ONLY.has(name))) return null;
  const url = PAGES[name];
  if (!url) return null;
  return { url, host: new URL(url).hostname.replace(/^www\./, "") };
}

/** A key needs fixing when it is refused, held back by its limits, or missing. */
export const NEEDS_FIX = ["not working", "limited", "paused", "no key"] as const;

/** Keys the page can test besides the bots' chain models (lib/key-checks.ts has the checks; this list is for the page). */
export const CHECKABLE = new Set(["dahl", "freetheai", "langsearch", "microlink", "apify"]);
