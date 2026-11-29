// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { BOARD_WORDS } from "./ext-board-words.ts";

export const chatLink = (slug: string) => `/#chat=${encodeURIComponent(slug)}`;

export function alertHref(a: { type: string; bot: string; href: string | null }): string | null {
  const h = a.href;
  if (!h) return null;
  if (h.startsWith("peek-task:") || (a.type === "task" && !(BOARD_WORDS.taskLink && /^https?:\/\//.test(h)))) return `/work-plan#${encodeURIComponent(a.bot)}`;
  const old = /^\/bots\/([^/#?]+)/.exec(h);
  if (old) return `/work-plan#${old[1]}`;
  const chat = /^\/work-plan#([^/]+)\/chat$/.exec(h);
  if (chat) return chatLink(decodeURIComponent(chat[1]));
  if (a.type === "provider" && h === "/settings/providers") return "/settings/providers#finds";
  return h;
}
