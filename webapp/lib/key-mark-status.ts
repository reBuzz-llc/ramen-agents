
export function markedStatus(available: string, verdict?: string | null): { label: "Unusable" | "Declined"; second: string } | null {
  if (verdict !== "unusable" && verdict !== "rejected") return null;
  if (available !== "ready" && available !== "on file" && available !== "no key") return null;
  return { label: verdict === "rejected" ? "Declined" : "Unusable", second: available === "ready" ? "key answers a test" : available === "no key" ? "no key on this Mac" : "key not tested" };
}

/** The confirm box: at least 16 characters, and always the whole name plus room for the caret and the padding. */
export const confirmBasis = (name: string) => `calc(${Math.max(16, name.length + 2)}ch + 1.25rem)`;
