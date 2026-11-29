// A short handle for telling the members apart at a glance: the first three letters of the distinctive name, then A for
// an agent or B for a bot --
//
//   agent  runs its own loop: it decides each step with a model and keeps a journal.
//   bot    runs on a timer or a trigger and follows fixed rules: it has no loop of its own. Marked in its config with
//          [agent] not_a_bot_run_agent = true.
//
// Display only: members keep their full names in their prompts, in their messages to each other and in the boards,
// because a full name carries a role a handle does not, and they address one another by exact name. Pure and
// dependency-free, so the server can stamp it on a profile and the browser can use it. A name whose first three letters
// would mislead or clash takes its chosen handle from lib/ext-team.ts (HANDLES).
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { HANDLES as CHOSEN } from "./ext-team.ts";

type Kind = "agent" | "bot";

export function handleFor(name: string, kind: Kind = "agent"): string {
  const chosen = CHOSEN[name.trim().toLowerCase()];
  if (chosen) return chosen;
  const words = name
    .trim()
    .replace(/^the\s+/i, "")
    .split(/[\s\-_]+/)
    .filter(Boolean);
  const stem = (words[0] ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 3);
  return stem ? `${stem}${kind === "bot" ? "B" : "A"}` : "?";
}
