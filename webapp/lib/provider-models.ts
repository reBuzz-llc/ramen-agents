// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { TEAM } from "./ext-team.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { PUBLIC_LIST } from "./ext-about.ts";
export function isTextModel(id: string): boolean {
  return !/(flux|sdxl|stable-diffusion|\bsd[-_]?\d|dall-?e|imagen|midjourney|kandinsky|playground-v|ideogram|recraft|whisper|\btts\b|speech|audio|music|\bveo\b|sora|kling|video|image-gen|txt2img|img2img|embed|rerank|moderation)/i.test(id);
}

export function noApiKnown(f: { endpoint: string; sources: string[] }): boolean {
  let u: URL;
  try {
    u = new URL(f.endpoint);
  } catch {
    return true;
  }
  const apiLike = /(^|\.)api\.|inference|openai|\/v\d|\/api\b|\/models?\b/i.test(`${u.hostname}${u.pathname}`);
  const docs = f.sources.some((s) => /docs?\.|\/docs?\b|\/api\b|developer/i.test(s));
  return !apiLike && !docs && (u.pathname === "/" || u.pathname === "");
}

export type WebAnswer = "" | "html" | "botcheck";
const BOT_CHECK = /just a moment|challenges\.cloudflare\.com|cf-chl|cf-browser-verification|attention required|checking your browser|ddos-guard|captcha/i;
/** Whether an answer is a web page (or a website's bot check) rather than an API's (pure). */
export function webAnswer(body: string, contentType = ""): WebAnswer {
  const html = /text\/html/i.test(contentType) || /^\s*(<!doctype html|<html)/i.test(body);
  if (!html) return "";
  return BOT_CHECK.test(body) ? "botcheck" : "html";
}
export const WEB_SAYS: Record<"html" | "botcheck", string> = {
  botcheck: "This address answered with a website's bot check, not an API. It is probably the provider's website; use its API address (its docs name it).",
  html: "This address answered with a web page, not an API. It is probably the provider's website; use its API address (its docs name it).",
};

export const SET_ON_DASHBOARD = "set on the dashboard";
export const UNUSABLE_REASONS = ["too small", "needs a card", "disguises itself", "not for commercial use"];

export const MARKS_REACH = PUBLIC_LIST ? `Marks reach the public free-API list once a day through ${TEAM.marketing}, after your yes on the push.` : "";
export const TICK_WORDS = "Include my note on the public free-API list";
export const TICK_LINE = PUBLIC_LIST ? `The verdict goes to the list either way, once a day through ${TEAM.marketing}. Left unticked, the note stays here.` : "";
/** A row the public page lists today: marked usable or unusable, and not switched off. */
export const onPublicPage = (v: { verdict: string; listed?: boolean }) => (v.verdict === "usable" || v.verdict === "unusable") && v.listed !== false;
export const quickMark = (v: { verdict: string; by: string }) => v.verdict === "rejected" && v.by === SET_ON_DASHBOARD;

export function notesVsList(noteModels: string[], ids: string[]): { notes: string; list: string } | null {
  const bare = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, "").replace(/[^a-z0-9]+/g, "");
  const names = noteModels.map(bare).filter((n) => n.length >= 2 && n !== "auto");
  if (!names.length || !ids.length) return null;
  const listed = ids.map(bare);
  if (names.some((n) => listed.some((id) => id.includes(n)))) return null;
  return { notes: noteModels.join(", "), list: `${ids.slice(0, 3).join(", ")}${ids.length > 3 ? `, and ${ids.length - 3} more` : ""}` };
}

export function markTone(verdict: string, ownerQuick: boolean): "good" | "bad" | "warn" {
  if (verdict === "usable") return "good";
  if (verdict === "unusable" || ownerQuick) return "bad";
  return "warn";
}

export function notAnswering(v: { verdict: string; name: string; slug: string }, down: string[]): boolean {
  if (v.verdict !== "usable") return false;
  const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const mine = new Set([n(v.name), n(v.slug)]);
  return down.some((d) => mine.has(n(d)));
}

export const TOOL_KEY_LINE = "Saved for when a member is wired to use this tool; a key alone does nothing yet.";
export const NO_API_ASK = "If you found its API address, enter it";
export const NO_API_NOTE = "No API found by the Scout: it found no programmatic way in.";
export const RESTORE_LINE = "Restore puts the key file back under its name. Nothing uses it until a member is wired to it.";
