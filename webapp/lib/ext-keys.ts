// The starter's version of lib/ext-keys.ts: its own keys are Peek's and the portal's
// (made in their checkout, not on a provider's site); nothing else is an own key.
export const NEW_KEY: Record<string, string> = {};

export const OWN_KINDS: Record<string, string> = {};

export const OWN_KEYS = /^(peek-|portal-)/;

export const OFF_MAC: Record<string, string[]> = {};

/** The note beside a keyed provider outside the chain: a paid key is kept on file; nothing by name. */
export const IDLE_NOTES: { paid: string; byName: Record<string, string> } = { paid: "kept on file only", byName: {} };

/** The Key providers page's subtitle: its All providers list adds, tests, deletes and marks. */
export const PROVIDERS_SUBTITLE = "Every provider and key: add, test, delete and mark";

/** A key whose name starts so is this install's own service: Peek's and the portal's API keys. */
export const OWN_PREFIX_KINDS: [string, string][] = [["peek-", "Peek API"], ["portal-", "Portal API"]];

/** The starter runs on free tiers: a pay-as-you-go provider gets no key page and no prompt to make a key. */
export const FREE_ONLY = true;

/** Key files that are no provider, so the allowance page never lists them: the portal's and Peek's own keys. */
export const NOT_PROVIDER_KEYS = /^(portal-|peek-|notion$|cloudflare-r2$)/;
