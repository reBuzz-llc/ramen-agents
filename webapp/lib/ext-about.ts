// The starter's version of lib/ext-about.ts: the engine is the starter's engine branch, and there is no default
// blog address.
export const ENGINE_REPO = { url: "https://github.com/reBuzz-llc/ramen-agents/tree/engine", label: "ramen-agents (engine branch)" } as const;

export const BLOG_DEFAULT = "";

/** What the places data covers: the starter claims no coverage. */
export const PLACES_COVER = "";

/** The starter publishes no free-API list, so the marks have no public tick. */
export const PUBLIC_LIST = false;

/** No Arena snapshot in the starter. */
export const ARENA_FILE = "";

/** No count start to correct: the member window counts from the first sample the engine kept. */
export const COUNT_STARTS: Record<string, { byModelAt?: string }> = {};
