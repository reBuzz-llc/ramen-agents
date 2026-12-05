// The quality checks' words and lines (lib/draft-checks.ts), apart so a screen can use them.
export const CHECK_WORDS = ["greeting", "pain point", "price", "length", "sign-off", "invented figures", "website claim", "wording"] as const;
export type CheckWord = (typeof CHECK_WORDS)[number];

/** The note's words for this channel, in order; none when the note is another channel's or names no check we know. */
export function checksIn(detail: string, channel: "email" | "whatsapp"): CheckWord[] {
  const m = /^(email|whatsapp): fails (.+)$/.exec(detail.trim());
  if (!m || m[1] !== channel) return [];
  return m[2].split(",").map((w) => w.trim()).filter((w): w is CheckWord => (CHECK_WORDS as readonly string[]).includes(w));
}
export const checkLine = (words: readonly string[]) => `Check before sending: fails ${words.join(", ")}`;
export const heldLine = (words: readonly string[]) => `Held: this draft fails a quality check (${words.join(", ")}). It waits for a rewrite; you can edit it yourself to release it.`;

