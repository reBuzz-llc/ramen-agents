// The starter's version of lib/ext-team.ts: plain words for whoever runs this install, and no one's name.
export const TEAM = {
  keeper: "whoever runs this install",
  marketing: "whoever publishes the list",
  validator: "the Validator",
} as const;

export const OLD_NAMES: readonly string[] = [];

/** Handles chosen instead of the first three letters of a name: none in the starter. */
export const HANDLES: Record<string, string> = {};

/** Members only another install has: none here. */
export const OWN_OUTPUT_MORE: Record<string, { label: string; where: string }> = {};

/** The sentences that say who acts on an answer. */
export const LINES = {
  forgeBuild: "It goes on the build list.",
  proposalSaved: "Saved; it is acted on next.",
  asker: "whoever asked",
  againSaved: "Your new answer is saved. What was done on the first stays until the new one is acted on.",
  restart: "Start it again from its card, or: sh scripts/restart-bot.sh <slug>.",
  glossaryKeeper: "Edit the file to change them",
  waiting: "waiting to be applied",
} as const;

/** Refusal labels for rules only another install's Validator has: none here. */
export const LABELS_MORE: [RegExp, string][] = [];
