import { appendFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { localIso } from "./local-time.ts";

export type ChatLine = { ts: string; from: string; text: string };
export const MAX_CHAT = 500;


/** The lines of a chat file, oldest first, the last `limit`; a torn or malformed line is skipped. */
export function parseChat(text: string, limit = 100): ChatLine[] {
  const out: ChatLine[] = [];
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    try {
      const o = JSON.parse(raw) as Record<string, unknown>;
      if (typeof o.ts === "string" && typeof o.from === "string" && typeof o.text === "string") out.push({ ts: o.ts, from: o.from, text: o.text });
    } catch {
      /* a line still being written */
    }
  }
  return out.slice(-limit);
}

export async function readChat(file: string, limit = 100): Promise<ChatLine[]> {
  return parseChat(await readFile(/*turbopackIgnore: true*/ file, "utf8").catch(() => ""), limit);
}

/** The owner's text as one line: newlines become spaces, trimmed; null when empty or longer than 500 characters. */
export function cleanText(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s*[\r\n]+\s*/g, " ").trim();
  return t && t.length <= MAX_CHAT ? t : null;
}

const exists = (p: string) => stat(/*turbopackIgnore: true*/ p).then(() => true, () => false);

/** Post the owner's line: append it to the chat file, then drop the message into the bot's inbox. */
export async function postChat(o: { chatFile: string; ws: string; text: string; now?: number }): Promise<{ line: ChatLine; inbox: string }> {
  const ts = localIso(o.now ?? Date.now());
  const line: ChatLine = { ts, from: "Owner", text: o.text };
  await mkdir(/*turbopackIgnore: true*/ path.dirname(o.chatFile), { recursive: true });
  await appendFile(/*turbopackIgnore: true*/ o.chatFile, JSON.stringify(line) + "\n", { flag: "a" });
  const inboxDir = path.join(o.ws, "inbox");
  await mkdir(/*turbopackIgnore: true*/ inboxDir, { recursive: true });
  const stamp = ts.replace("T", "-").replace(/:/g, "");
  let file = path.join(inboxDir, `${stamp}-owner.json`);
  for (let n = 2; await exists(file); n++) file = path.join(inboxDir, `${stamp}-owner-${n}.json`); // two in one second
  const tmp = path.join(inboxDir, `.${path.basename(file)}.${process.pid}.tmp`);
  await writeFile(/*turbopackIgnore: true*/ tmp, JSON.stringify({ from: "Owner", kind: "message", sent_at: ts, text: o.text }, null, 1));
  await rename(tmp, file);
  return { line, inbox: file };
}

export function lastReplyTs(lines: ChatLine[]): string | null {
  const last = lines[lines.length - 1];
  return last && last.from !== "Owner" ? last.ts : null;
}

export async function latestReplies(dir: string, slugs: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  await Promise.all(slugs.map(async (s) => (out[s] = lastReplyTs(await readChat(path.join(dir, `${s}.jsonl`), 500)))));
  return out;
}

export async function chatTimes(dir: string, slugs: string[]): Promise<Record<string, { owner: string | null; agent: string | null }>> {
  const out: Record<string, { owner: string | null; agent: string | null }> = {};
  await Promise.all(
    slugs.map(async (s) => {
      const lines = await readChat(path.join(dir, `${s}.jsonl`), 500);
      const last = (owner: boolean) => [...lines].reverse().find((l) => (l.from === "Owner") === owner)?.ts ?? null;
      out[s] = { owner: last(true), agent: last(false) };
    }),
  );
  return out;
}
